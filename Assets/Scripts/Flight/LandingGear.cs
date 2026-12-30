using UnityEngine;

namespace Skybound.Flight
{
    /// <summary>Three-point spring/damper gear with tyre friction limited by contact load.</summary>
    public sealed class LandingGear : MonoBehaviour
    {
        public Rigidbody aircraftBody;
        public bool gearDown = true;
        public bool brakes;
        [Range(-1f, 1f)] public float steeringInput;
        public float noseSteerMaxDegrees = 60f;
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

        public void ResetContactState()
        {
            for (int i = 0; i < compression.Length; i++) compression[i] = 0f;
        }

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
            {
                compression[index] = 0f;
                return;
            }

            float deflection = Mathf.Clamp(rayLength - hit.distance, 0f, strutTravel);
            Vector3 pointVelocity = aircraftBody.GetPointVelocity(hit.point);
            float compressionRate = (deflection - compression[index]) / Time.fixedDeltaTime;
            compression[index] = deflection;
            float normalLoad = Mathf.Max(0f, springRate * deflection + damperRate * compressionRate);
            aircraftBody.AddForceAtPosition(hit.normal * normalLoad, hit.point, ForceMode.Force);

            float steerScale = Mathf.Clamp01(1f - pointVelocity.magnitude / 35f);
            Vector3 wheelForward = index == 0
                ? Quaternion.AngleAxis(steeringInput * noseSteerMaxDegrees * steerScale, hit.normal) * transform.forward
                : transform.forward;
            Vector3 forward = Vector3.ProjectOnPlane(wheelForward, hit.normal).normalized;
            Vector3 right = Vector3.Cross(hit.normal, forward).normalized;
            float longitudinal = Vector3.Dot(pointVelocity, forward);
            float lateral = Vector3.Dot(pointVelocity, right);

            float longitudinalForce = -longitudinal * aircraftBody.mass / Time.fixedDeltaTime;
            if (Mathf.Abs(longitudinal) > 0.1f)
                longitudinalForce -= Mathf.Sign(longitudinal) * normalLoad * rollingResistance;
            if (brakes && Mathf.Abs(longitudinal) > 0.1f)
                longitudinalForce -= Mathf.Sign(longitudinal) * Mathf.Min(brakeForcePerWheel, normalLoad * tyreGrip);
            longitudinalForce = Mathf.Clamp(longitudinalForce, -normalLoad * tyreGrip, normalLoad * tyreGrip);

            float lateralForce = -lateral * aircraftBody.mass / Time.fixedDeltaTime;
            lateralForce = Mathf.Clamp(lateralForce, -normalLoad * tyreGrip, normalLoad * tyreGrip);
            aircraftBody.AddForceAtPosition(forward * longitudinalForce + right * lateralForce, hit.point, ForceMode.Force);
        }
    }
}