using UnityEngine;
namespace Skybound.Flight
{
    public sealed class ChaseCamera : MonoBehaviour
    {
        public Transform target;
        public Vector3 localOffset = new Vector3(0f, 5f, -24f);
        public float positionSmooth = 4f, rotationSmooth = 3f;
        public bool cockpitView;
        public Vector3 cockpitOffset = new Vector3(0f, 2.1f, 1.7f);
        public void ToggleView() { cockpitView = !cockpitView; }

        private void Start()
        {
            if (target == null) return;
            transform.position = target.TransformPoint(cockpitView ? cockpitOffset : localOffset);
            transform.rotation = cockpitView
                ? target.rotation
                : Quaternion.LookRotation(target.position + target.forward * 18f - transform.position, target.up);
        }

        private void LateUpdate()
        {
            if (target == null) return;
            Vector3 desiredPosition = target.TransformPoint(cockpitView ? cockpitOffset : localOffset);
            Quaternion desiredRotation = cockpitView ? target.rotation :
                Quaternion.LookRotation(target.position + target.forward * 18f - transform.position, target.up);
            float p = 1f - Mathf.Exp(-(cockpitView ? 12f : positionSmooth) * Time.deltaTime);
            float r = 1f - Mathf.Exp(-(cockpitView ? 12f : rotationSmooth) * Time.deltaTime);
            transform.position = Vector3.Lerp(transform.position, desiredPosition, p);
            transform.rotation = Quaternion.Slerp(transform.rotation, desiredRotation, r);
        }
    }
}