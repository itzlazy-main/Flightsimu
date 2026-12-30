using UnityEngine;

namespace Skybound.Flight
{
    /// <summary>
    /// First native Unity flight model. Generic transport-class approximation;
    /// not certified or calibrated to a particular aircraft.
    /// Uses Rigidbody forces in SI units (metres, seconds, kilograms, newtons).
    /// </summary>
    [RequireComponent(typeof(Rigidbody))]
    public sealed class FlightModel : MonoBehaviour
    {
        [Header("Mass and geometry")]
        [SerializeField] private float massKg = 63000f;
        [SerializeField] private float wingAreaM2 = 122.6f;
        [SerializeField] private float wingspanM = 35.8f;
        [SerializeField] private float oswaldEfficiency = 0.82f;

        [Header("Aerodynamics — generic initial estimates")]
        [SerializeField] private float zeroLiftDrag = 0.022f;
        [SerializeField] private float liftSlopePerRadian = 5.2f;
        [SerializeField] private float maxAttachedAoADeg = 14f;
        [SerializeField] private float postStallLiftSlope = 1.2f;
        [SerializeField] private float controlLiftPerRadian = 0.65f;
        [SerializeField] private float sideForceSlope = -0.8f;
        [SerializeField] private float rollDamping = 0.55f;
        [SerializeField] private float pitchDamping = 0.75f;
        [SerializeField] private float yawDamping = 0.5f;

        [Header("Propulsion")]
        [SerializeField] private float maxThrustPerEngineN = 126000f;
        [SerializeField] private float engineArmM = 5.45f;
        [SerializeField, Range(0f, 1f)] private float throttle = 0.35f;
        [SerializeField] private int engineCount = 2;

        [Header("Control response")]
        [SerializeField] private float pitchRate = 1.4f;
        [SerializeField] private float rollRate = 1.6f;
        [SerializeField] private float yawRate = 0.8f;
        [SerializeField] private float actuatorSpeed = 2.5f;
        [SerializeField] private float groundSteeringFadeSpeed = 35f;

        [Header("Live state (read only)")]
        [SerializeField] private float indicatedAirspeedKnots;
        [SerializeField] private float altitudeMeters;
        [SerializeField] private float angleOfAttackDegrees;
        [SerializeField] private float mach;
        [SerializeField] private float loadFactor;
        [SerializeField] private float densityKgM3;

        private Rigidbody body;
        private float elevator;
        private float aileron;
        private float rudder;
        private bool gearDown = true;
        private Vector3 spawnPosition;
        private Quaternion spawnRotation;

        public float IASKnots => indicatedAirspeedKnots;
        public float AltitudeMeters => altitudeMeters;
        public float AoADegrees => angleOfAttackDegrees;
        public float Mach => mach;
        public float LoadFactor => loadFactor;
        public float Throttle => throttle;
        public bool GearDown => gearDown;

        private void Awake()
        {
            body = GetComponent<Rigidbody>();
            body.mass = massKg;
            body.useGravity = true;
            body.interpolation = RigidbodyInterpolation.Interpolate;
            body.collisionDetectionMode = CollisionDetectionMode.ContinuousDynamic;
            body.angularDamping = 0.15f;
            body.centerOfMass = new Vector3(0f, -0.15f, 0f);
            body.inertiaTensor = new Vector3(8.5e6f, 1.15e7f, 4.1e6f);
            spawnPosition = transform.position;
            spawnRotation = transform.rotation;
        }

        private void Update()
        {
            float pitchInput = (Input.GetKey(KeyCode.W) ? 1f : 0f) - (Input.GetKey(KeyCode.S) ? 1f : 0f);
            float rollInput = (Input.GetKey(KeyCode.D) ? 1f : 0f) - (Input.GetKey(KeyCode.A) ? 1f : 0f);
            float yawInput = (Input.GetKey(KeyCode.E) ? 1f : 0f) - (Input.GetKey(KeyCode.Q) ? 1f : 0f);

            elevator = Mathf.MoveTowards(elevator, pitchInput, actuatorSpeed * Time.deltaTime);
            aileron = Mathf.MoveTowards(aileron, rollInput, actuatorSpeed * Time.deltaTime);
            rudder = Mathf.MoveTowards(rudder, yawInput, actuatorSpeed * Time.deltaTime);

            if (Input.GetKey(KeyCode.LeftShift)) throttle = Mathf.Clamp01(throttle + Time.deltaTime * 0.25f);
            if (Input.GetKey(KeyCode.LeftControl)) throttle = Mathf.Clamp01(throttle - Time.deltaTime * 0.25f);
            if (Input.GetKeyDown(KeyCode.G)) gearDown = !gearDown;
            if (Input.GetKeyDown(KeyCode.R)) ResetAircraft();
        }

        private void ResetAircraft()
        {
            body.velocity = Vector3.zero;
            body.angularVelocity = Vector3.zero;
            transform.SetPositionAndRotation(spawnPosition, spawnRotation);
            throttle = 0.35f;
            elevator = aileron = rudder = 0f;
            gearDown = true;
        }

        private void FixedUpdate()
        {
            altitudeMeters = transform.position.y;
            float rho = DensityAtAltitude(altitudeMeters, out float temperature, out float pressure);
            densityKgM3 = rho;

            Vector3 airVelocityWorld = body.velocity; // Calm-air prototype; wind is a later system.
            Vector3 airVelocityBody = transform.InverseTransformDirection(airVelocityWorld);
            float speed = airVelocityBody.magnitude;
            if (speed < 0.5f)
            {
                ApplyThrust(rho, 0f);
                return;
            }

            float forwardSpeed = Mathf.Max(0.1f, airVelocityBody.z);
            float alpha = Mathf.Atan2(-airVelocityBody.y, forwardSpeed);
            float beta = Mathf.Asin(Mathf.Clamp(airVelocityBody.x / speed, -1f, 1f));
            angleOfAttackDegrees = alpha * Mathf.Rad2Deg;
            float soundSpeed = Mathf.Sqrt(1.4f * 287.05f * temperature);
            mach = speed / soundSpeed;
            float q = 0.5f * rho * speed * speed;

            float maxAlpha = maxAttachedAoADeg * Mathf.Deg2Rad;
            float cl;
            if (Mathf.Abs(alpha) <= maxAlpha)
                cl = liftSlopePerRadian * alpha;
            else
                cl = Mathf.Sign(alpha) * (liftSlopePerRadian * maxAlpha +
                    postStallLiftSlope * (Mathf.Abs(alpha) - maxAlpha));
            cl += controlLiftPerRadian * elevator;
            cl = Mathf.Clamp(cl, -1.5f, 2.2f);

            float aspectRatio = wingspanM * wingspanM / wingAreaM2;
            float inducedK = 1f / (Mathf.PI * aspectRatio * oswaldEfficiency);
            float cd = zeroLiftDrag + inducedK * cl * cl + 0.8f * beta * beta;
            if (mach > 0.72f) cd += 0.12f * Mathf.Pow((mach - 0.72f) / 0.28f, 2f);
            cd = Mathf.Clamp(cd, 0.015f, 1.5f);

            Vector3 flowDirection = airVelocityWorld.normalized;
            Vector3 liftDirection = Vector3.Cross(flowDirection, transform.right).normalized;
            if (Vector3.Dot(liftDirection, transform.up) < 0f) liftDirection = -liftDirection;
            Vector3 lift = liftDirection * (q * wingAreaM2 * cl);
            Vector3 drag = -flowDirection * (q * wingAreaM2 * cd);
            Vector3 side = -transform.right * (q * wingAreaM2 * sideForceSlope * beta);
            body.AddForce(lift + drag + side, ForceMode.Force);

            ApplyThrust(rho, mach);
            ApplyMoments(q, alpha, beta, airVelocityBody);
            if (Input.GetKey(KeyCode.Space) && transform.position.y < 4f)
            {
                Vector3 groundVelocity = Vector3.ProjectOnPlane(body.velocity, Vector3.up);
                body.AddForce(-groundVelocity * 18000f, ForceMode.Force);
            }
            indicatedAirspeedKnots = speed * Mathf.Sqrt(rho / 1.225f) * 1.943844f;
            loadFactor = Vector3.Dot(lift, transform.up) / (massKg * 9.80665f);
        }

        private void ApplyThrust(float rho, float currentMach)
        {
            float densityLapse = Mathf.Pow(Mathf.Clamp(rho / 1.225f, 0f, 1.2f), 0.72f);
            float ramLapse = Mathf.Clamp(1f - 0.22f * currentMach, 0.58f, 1f);
            float thrust = maxThrustPerEngineN * engineCount * throttle * densityLapse * ramLapse;
            body.AddForce(transform.forward * thrust, ForceMode.Force);
        }

        private void ApplyMoments(float q, float alpha, float beta, Vector3 velocityBody)
        {
            float speed = Mathf.Max(1f, velocityBody.magnitude);
            float p = Vector3.Dot(body.angularVelocity, transform.forward);
            float qRate = Vector3.Dot(body.angularVelocity, transform.right);
            float r = Vector3.Dot(body.angularVelocity, transform.up);

            // Unity angular velocity is world-space; convert to local body axes.
            Vector3 rates = transform.InverseTransformDirection(body.angularVelocity);
            p = rates.z; qRate = rates.x; r = rates.y;

            float rollMoment = q * wingAreaM2 * wingspanM * (-0.08f * beta + 0.12f * aileron)
                               - rollDamping * p * speed * 12000f;
            float pitchMoment = q * wingAreaM2 * 4.0f * (-0.45f * alpha + 0.9f * elevator)
                                - pitchDamping * qRate * speed * 15000f;
            float yawMoment = q * wingAreaM2 * wingspanM * (sideForceSlope * beta + 0.08f * rudder)
                              - yawDamping * r * speed * 10000f;

            // Body axes: x right, y up, z forward.
            body.AddRelativeTorque(new Vector3(pitchMoment, yawMoment, rollMoment), ForceMode.Force);
        }

        private static float DensityAtAltitude(float altitude, out float temperature, out float pressure)
        {
            const float t0 = 288.15f;
            const float p0 = 101325f;
            const float lapse = 0.0065f;
            const float gas = 287.05f;
            const float gravity = 9.80665f;
            float h = Mathf.Clamp(altitude, -500f, 20000f);
            if (h <= 11000f)
            {
                temperature = t0 - lapse * h;
                pressure = p0 * Mathf.Pow(temperature / t0, gravity / (gas * lapse));
            }
            else
            {
                float t11 = t0 - lapse * 11000f;
                float p11 = p0 * Mathf.Pow(t11 / t0, gravity / (gas * lapse));
                temperature = t11;
                pressure = p11 * Mathf.Exp(-gravity * (h - 11000f) / (gas * t11));
            }
            return pressure / (gas * temperature);
        }
    }
}
