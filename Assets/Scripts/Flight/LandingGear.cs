using UnityEngine;

namespace Skybound.Flight
{
    /// <summary>Three-point spring/damper gear with tyre friction at contact patches.</summary>
    public sealed class LandingGear : MonoBehaviour
    {
        public Rigidbody aircraftBody;
        public bool gearDown = true;
        public bool brakes;\n        [Range(-1f, 1f)] public float steeringInput;\n        public float noseSteerMaxDegrees = 60f;
        public float strutTravel = 0.42f;
        public float springRate = 1.8e6f;
        public float damperRate = 2.2e5f;
        public float tyreGrip = 1.15f;
        public float rollingResistance = 0.018f;
        public float brakeForcePerWheel = 85000f;
        public LayerMask groundMask = ~0;
        public Vector3[] wheelLocations =
        {
            new Vector3(0f, -1.1f, 4.6f),
            new Vector3(-4.4f, -1.05f, -1.8f),
            new Vector3(4.4f, -1.05f, -1.8f)
        };
        private readonly float[] compression = new float[3];

        private void Reset() { aircraftBody = GetComponent<Rigidbody>(); }
        private void FixedUpdate()
        {
            if (aircraftBody == null) aircraftBody = GetComponent<Rigidbody>();
            if (!gearDown || aircraftBody == null) return;
            for (int i = 0; i < wheelLocations.Length; i++) SolveWheel(i);
        }

        private void SolveWheel(int index)
        {
            Vector3 anchor = transform.TransformPoint(wheelLocations[index]);
            Vector3 down = -transform.up;
            float rayLength = strutTravel + 0.32f;
            if (!Physics.Raycast(anchor, down, out RaycastHit hit, rayLength, groundMask, QueryTriggerInteraction.Ignore))
            { compression[index] = 0f; return; }

            float deflection = Mathf.Clamp(rayLength - hit.distance, 0f, strutTravel);
            Vector3 pointVelocity = aircraftBody.GetPointVelocity(hit.point);
            float compressionRate = (deflection - compression[index]) / Time.fixedDeltaTime;
            compression[index] = deflection;
            float normal = Mathf.Max(0f, springRate * deflection + damperRate * compressionRate);
            aircraftBody.AddForceAtPosition(hit.normal * normal, hit.point, ForceMode.Force);

            Vector3 forward = Vector3.ProjectOnPlane(transform.forward, hit.normal).normalized;
            Vector3 right = Vector3.Cross(hit.normal, forward).normalized;
            float longitudinal = Vector3.Dot(pointVelocity, forward);
            float lateral = Vector3.Dot(pointVelocity, right);
            float normalLoad = normal;
            float brake = brakes ? brakeForcePerWheel : 0f;
            float longitudinalForce = -Mathf.Sign(longitudinal) *
                Mathf.Min(normalLoad * (rollingResistance + (brakes ? 0.85f : 0f)), Mathf.Abs(longitudinal) * aircraftBody.mass / Time.fixedDeltaTime);
            float lateralForce = -lateral * aircraftBody.mass / Time.fixedDeltaTime;
            lateralForce = Mathf.Clamp(lateralForce, -normalLoad * tyreGrip, normalLoad * tyreGrip);
            aircraftBody.AddForceAtPosition(forward * (longitudinalForce - Mathf.Sign(longitudinal) * brake) +
                right * lateralForce, hit.point, ForceMode.Force);
        }
    }
}
