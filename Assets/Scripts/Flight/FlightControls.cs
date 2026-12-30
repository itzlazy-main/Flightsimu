using UnityEngine;

namespace Skybound.Flight
{
    /// <summary>Keyboard, legacy joystick axes and common USB gamepad fallback.</summary>
    public sealed class FlightControls : MonoBehaviour
    {
        [Range(0.01f, 0.35f)] public float deadZone = 0.08f;
        [Range(0.5f, 3f)] public float responseExponent = 1.25f;
        public float pitch, roll, yaw, throttle = 0.35f;
        public bool brakes, gearTogglePressed, resetPressed, flapTogglePressed;
        [Range(0f, 1f)] public float flaps;

        private void Update()
        {
            float keyPitch = (Input.GetKey(KeyCode.W) ? 1f : 0f) - (Input.GetKey(KeyCode.S) ? 1f : 0f);
            float keyRoll = (Input.GetKey(KeyCode.D) ? 1f : 0f) - (Input.GetKey(KeyCode.A) ? 1f : 0f);
            float keyYaw = (Input.GetKey(KeyCode.E) ? 1f : 0f) - (Input.GetKey(KeyCode.Q) ? 1f : 0f);

            // Unity legacy joystick axes: X/Y and 3/4 are common; users can remap in Inspector.
            float joyRoll = SafeAxis("Horizontal");
            float joyPitch = -SafeAxis("Vertical");
            float joyYaw = SafeAxis("JoystickYaw");
            if (Mathf.Abs(joyYaw) < deadZone) joyYaw = SafeAxis("JoystickRudder");

            roll = Shape(Mathf.Abs(joyRoll) > deadZone ? joyRoll : keyRoll);
            pitch = Shape(Mathf.Abs(joyPitch) > deadZone ? joyPitch : keyPitch);
            yaw = Shape(Mathf.Abs(joyYaw) > deadZone ? joyYaw : keyYaw);

            float throttleAxis = SafeAxis("Throttle");
            if (Mathf.Abs(throttleAxis) > deadZone) throttle = Mathf.Clamp01((1f - throttleAxis) * 0.5f);
            else
            {
                if (Input.GetKey(KeyCode.LeftShift)) throttle += Time.deltaTime * 0.22f;
                if (Input.GetKey(KeyCode.LeftControl)) throttle -= Time.deltaTime * 0.22f;
                throttle = Mathf.Clamp01(throttle);
            }
            brakes = Input.GetKey(KeyCode.Space) || Input.GetKey(KeyCode.JoystickButton0);
            gearTogglePressed = Input.GetKeyDown(KeyCode.G) || Input.GetKeyDown(KeyCode.JoystickButton1);
            resetPressed = Input.GetKeyDown(KeyCode.R);
            flapTogglePressed = Input.GetKeyDown(KeyCode.F);
            if (flapTogglePressed) flaps = flaps >= 0.95f ? 0f : 1f;

            if (Input.GetKeyDown(KeyCode.JoystickButton4)) throttle = Mathf.Clamp01(throttle - 0.05f);
            if (Input.GetKeyDown(KeyCode.JoystickButton5)) throttle = Mathf.Clamp01(throttle + 0.05f);
        }

        private float Shape(float value)
        {
            if (Mathf.Abs(value) <= deadZone) return 0f;
            float normalized = (Mathf.Abs(value) - deadZone) / (1f - deadZone);
            return Mathf.Sign(value) * Mathf.Pow(Mathf.Clamp01(normalized), responseExponent);
        }

        private static float SafeAxis(string axis)
        {
            try { return Mathf.Clamp(Input.GetAxisRaw(axis), -1f, 1f); }
            catch { return 0f; }
        }
    }
}
