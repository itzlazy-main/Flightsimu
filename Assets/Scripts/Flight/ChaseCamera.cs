using UnityEngine;

namespace Skybound.Flight
{
    public sealed class ChaseCamera : MonoBehaviour
    {
        public Transform target;
        public Vector3 localOffset = new Vector3(0f, 5f, -24f);
        public float positionSmooth = 4f;
        public float rotationSmooth = 3f;\n        public bool cockpitView;\n        public Vector3 cockpitOffset = new Vector3(0f, 2.1f, 1.7f);

        private void LateUpdate()
        {
            if (target == null) return;
            Vector3 desiredPosition = target.TransformPoint(localOffset);
            transform.position = Vector3.Lerp(transform.position, desiredPosition, 1f - Mathf.Exp(-positionSmooth * Time.deltaTime));
            Quaternion desiredRotation = Quaternion.LookRotation(target.position + target.forward * 18f - transform.position, target.up);
            transform.rotation = Quaternion.Slerp(transform.rotation, desiredRotation, 1f - Mathf.Exp(-rotationSmooth * Time.deltaTime));
        }
    }
}
