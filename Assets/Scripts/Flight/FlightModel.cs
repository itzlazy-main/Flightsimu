using UnityEngine;

namespace Skybound.Flight
{
    /// <summary>
    /// Six-degree-of-freedom rigid-body flight model. Unity Rigidbody integrates
    /// three translational and three rotational degrees of freedom. Coefficients
    /// are provisional generic transport estimates, not aircraft-certified data.
    /// Body axes: +X right, +Y up, +Z forward. SI units throughout.
    /// </summary>
    [RequireComponent(typeof(Rigidbody))]
    [RequireComponent(typeof(FlightControls))]
    [RequireComponent(typeof(LandingGear))]
    public sealed class FlightModel : MonoBehaviour
    {
        [Header("Aircraft geometry / mass")]
        [SerializeField] private float massKg = 63000f;
        [SerializeField] private float wingArea = 122.6f;
        [SerializeField] private float span = 35.8f;
        [SerializeField] private float meanChord = 4.2f;
        [SerializeField] private float oswald = 0.82f;

        [Header("Aerodynamic coefficients — provisional")]
        [SerializeField] private float clAlpha = 5.2f;
        [SerializeField] private float clMax = 1.55f;
        [SerializeField] private float clMin = -1.1f;
        [SerializeField] private float stallAoA = 14f;
        [SerializeField] private float cd0 = 0.022f;
        [SerializeField] private float cyBeta = -0.8f;
        [SerializeField] private float cmAlpha = 0.72f;
        [SerializeField] private float clBeta = -0.08f;
        [SerializeField] private float cnBeta = 0.14f;

        [Header("Engines")]
        [SerializeField] private float maxThrustPerEngineN = 126000f;
        [SerializeField] private float engineArm = 5.45f;
        [SerializeField] private float throttleResponse = 0.35f;

        [Header("Live instruments")]
        [SerializeField] private float iasKnots, altitudeMeters, aoaDegrees, sideslipDegrees, mach, loadFactor, verticalSpeed;
        [SerializeField] private float leftEngineN1, rightEngineN1;
        [SerializeField] private bool gearDown = true;
        [SerializeField, Range(0f, 1f)] private float flapPosition;

        private Rigidbody rb;
        private FlightControls controls;
        private LandingGear gear;
        private float elevator, aileron, rudder, actualThrottle = 0.35f;
        private Vector3 spawnPosition;
        private Quaternion spawnRotation;
        private const float G = 9.80665f;

        public float IASKnots => iasKnots;
        public float AltitudeMeters => altitudeMeters;
        public float AoADegrees => aoaDegrees;
        public float SideslipDegrees => sideslipDegrees;
        public float Mach => mach;
        public float LoadFactor => loadFactor;
        public float VerticalSpeed => verticalSpeed;
        public float Throttle => actualThrottle;
        public bool GearDown => gearDown;
        public float LeftEngineN1 => leftEngineN1;
        public float RightEngineN1 => rightEngineN1;
        public float FlapPosition => flapPosition;
        public Rigidbody Body => rb;

        public void SetSpawnPose(Vector3 position, Quaternion rotation)
        {
            spawnPosition = position;
            spawnRotation = rotation;
            rb.linearVelocity = Vector3.zero;
            rb.angularVelocity = Vector3.zero;
            transform.SetPositionAndRotation(position, rotation);
            elevator = aileron = rudder = 0f;
            actualThrottle = controls != null ? controls.throttle : 0.35f;
            flapPosition = 0f;
            gearDown = true;
            if (controls != null) controls.flaps = 0f;
            if (gear != null)
            {
                gear.gearDown = true;
                gear.brakes = false;
                gear.ResetContactState();
            }
        }

        private void Awake()
        {
            rb = GetComponent<Rigidbody>();
            controls = GetComponent<FlightControls>();
            gear = GetComponent<LandingGear>();
            rb.mass = massKg;
            rb.useGravity = true;
            rb.interpolation = RigidbodyInterpolation.Interpolate;
            rb.collisionDetectionMode = CollisionDetectionMode.ContinuousDynamic;
            rb.linearDamping = 0.015f;
            rb.angularDamping = 0.08f;
            rb.centerOfMass = new Vector3(0f, -0.15f, -0.2f);
            rb.inertiaTensor = new Vector3(8.5e6f, 1.15e7f, 4.1e6f);
            gear.aircraftBody = rb;
            spawnPosition = transform.position;
            spawnRotation = transform.rotation;
        }

        private void LateUpdate()
        {
            if (controls == null) return;
            if (controls.gearTogglePressed) gearDown = !gearDown;
            if (controls.resetPressed) ResetAircraft();
            if (controls.flapTogglePressed) flapPosition = controls.flaps;
            gear.gearDown = gearDown;
            gear.brakes = controls.brakes;
            gear.steeringInput = controls.yaw;
        }

        private void ResetAircraft()
        {
            rb.linearVelocity = Vector3.zero;
            rb.angularVelocity = Vector3.zero;
            transform.SetPositionAndRotation(spawnPosition, spawnRotation);
            actualThrottle = controls != null ? controls.throttle : 0.35f;
            elevator = aileron = rudder = 0f;
            flapPosition = 0f;
            if (controls != null) controls.flaps = 0f;
            gearDown = true;
            if (gear != null) gear.ResetContactState();
        }

        private void FixedUpdate()
        {
            float dt = Time.fixedDeltaTime;
            altitudeMeters = transform.position.y;
            float rho = Atmosphere.Density(altitudeMeters, out float temp, out _);
            Vector3 wind = Skybound.World.WeatherSystem.Instance != null
                ? Skybound.World.WeatherSystem.Instance.WindAt(transform.position, Time.fixedTime) : Vector3.zero;
            Vector3 relativeWorld = rb.linearVelocity - wind;
            Vector3 vBody = transform.InverseTransformDirection(relativeWorld);
            float speed = vBody.magnitude;
            float forward = Mathf.Max(0.1f, vBody.z);
            float alpha = Mathf.Atan2(-vBody.y, forward);
            float beta = Mathf.Asin(Mathf.Clamp(vBody.x / Mathf.Max(0.1f, speed), -1f, 1f));
            aoaDegrees = alpha * Mathf.Rad2Deg;
            sideslipDegrees = beta * Mathf.Rad2Deg;
            mach = speed / Mathf.Sqrt(1.4f * 287.05f * temp);
            iasKnots = speed * Mathf.Sqrt(rho / 1.225f) * 1.943844f;
            verticalSpeed = rb.linearVelocity.y * 196.8504f; // metres/second to feet/minute

            if (controls != null)
            {
                elevator = Mathf.MoveTowards(elevator, controls.pitch, 1.8f * dt);
                aileron = Mathf.MoveTowards(aileron, controls.roll, 2.4f * dt);
                rudder = Mathf.MoveTowards(rudder, controls.yaw, 2.0f * dt);
                actualThrottle = Mathf.MoveTowards(actualThrottle, controls.throttle, throttleResponse * dt);
            }

            float qbar = 0.5f * rho * speed * speed;
            if (speed > 1f)
            {
                float stall = stallAoA * Mathf.Deg2Rad;
                float cl = clAlpha * alpha;
                if (Mathf.Abs(alpha) > stall)
                {
                    // Keep lift continuous at stall onset, then progressively reduce it.
                    float excess = Mathf.Abs(alpha) - stall;
                    float clAtStall = Mathf.Min(clMax, clAlpha * stall);
                    float postStallLift = Mathf.Lerp(0.55f, clAtStall, Mathf.Exp(-2.2f * excess));
                    cl = Mathf.Sign(alpha) * postStallLift;
                }
                cl = Mathf.Clamp(cl + 0.42f * elevator + 0.48f * flapPosition, clMin, clMax);
                float aspect = span * span / wingArea;
                float k = 1f / (Mathf.PI * aspect * oswald);
                float cd = Mathf.Clamp(cd0 + 0.025f * flapPosition + k * cl * cl + 0.65f * beta * beta +
                    (mach > 0.72f ? 0.12f * Mathf.Pow((mach - 0.72f) / 0.28f, 2f) : 0f), 0.015f, 1.6f);
                float cy = cyBeta * beta + 0.12f * rudder;

                Vector3 liftDirectionBody = new Vector3(0f, Mathf.Cos(alpha), Mathf.Sin(alpha)).normalized;
                Vector3 liftBody = liftDirectionBody * (qbar * wingArea * cl);
                Vector3 dragBody = -vBody.normalized * (qbar * wingArea * cd);
                Vector3 sideBody = Vector3.right * (qbar * wingArea * cy);
                rb.AddRelativeForce(liftBody + dragBody + sideBody, ForceMode.Force);

                Vector3 rates = transform.InverseTransformDirection(rb.angularVelocity);
                float p = rates.z, q = rates.x, r = rates.y;
                float rollMoment = qbar * wingArea * span * (clBeta * beta + 0.16f * aileron - 0.48f * p * span / (2f * speed));
                float pitchMoment = qbar * wingArea * meanChord * (cmAlpha * alpha - 0.85f * elevator - 7.5f * q * meanChord / (2f * speed));
                float yawMoment = qbar * wingArea * span * (cnBeta * beta + 0.12f * rudder - 0.32f * r * span / (2f * speed));
                rb.AddRelativeTorque(new Vector3(pitchMoment, yawMoment, rollMoment), ForceMode.Force);
                loadFactor = cl * qbar * wingArea / (massKg * G);
            }
            else loadFactor = 0f;

            ApplyEngines(rho, mach);
        }

        private void ApplyEngines(float rho, float currentMach)
        {
            float densityLapse = Mathf.Pow(Mathf.Clamp(rho / 1.225f, 0.05f, 1.2f), 0.72f);
            float ram = Mathf.Clamp(1f - 0.22f * currentMach, 0.58f, 1f);
            float baseThrust = maxThrustPerEngineN * actualThrottle * densityLapse * ram;
            leftEngineN1 = Mathf.Lerp(leftEngineN1, actualThrottle * 100f, Time.fixedDeltaTime * 0.8f);
            rightEngineN1 = Mathf.Lerp(rightEngineN1, actualThrottle * 100f, Time.fixedDeltaTime * 0.8f);
            Vector3 left = transform.TransformPoint(new Vector3(-engineArm, -0.45f, 0.3f));
            Vector3 right = transform.TransformPoint(new Vector3(engineArm, -0.45f, 0.3f));
            rb.AddForceAtPosition(transform.forward * baseThrust, left, ForceMode.Force);
            rb.AddForceAtPosition(transform.forward * baseThrust, right, ForceMode.Force);
        }
    }

    public static class Atmosphere
    {
        public static float Density(float altitude, out float temperature, out float pressure)
        {
            const float t0 = 288.15f, p0 = 101325f, lapse = 0.0065f, gas = 287.05f, g = 9.80665f;
            float h = Mathf.Clamp(altitude, -500f, 20000f);
            if (h <= 11000f)
            {
                temperature = t0 - lapse * h;
                pressure = p0 * Mathf.Pow(temperature / t0, g / (gas * lapse));
            }
            else
            {
                float t11 = t0 - lapse * 11000f;
                float p11 = p0 * Mathf.Pow(t11 / t0, g / (gas * lapse));
                temperature = t11;
                pressure = p11 * Mathf.Exp(-g * (h - 11000f) / (gas * t11));
            }
            return pressure / (gas * temperature);
        }
    }
}
