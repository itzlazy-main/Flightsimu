using UnityEngine;
namespace Skybound.Flight
{
    /// <summary>Keyboard, USB joystick/gamepad and on-screen touch flight controls.</summary>
    public sealed class FlightControls : MonoBehaviour
    {
        [Range(0.01f, 0.35f)] public float deadZone = 0.08f;
        [Range(0.5f, 3f)] public float responseExponent = 1.25f;
        public float pitch, roll, yaw, throttle = 0.35f;
        public bool brakes, gearTogglePressed, resetPressed, flapTogglePressed, viewTogglePressed;
        [Range(0f, 1f)] public float flaps;
        private float touchPitch, touchRoll, touchYaw;
        private bool touchBrake, touchGear, touchFlaps, touchView, touchReset, touchThrottleUp, touchThrottleDown;

        private void Update()
        {
            float keyPitch = (Input.GetKey(KeyCode.W) ? 1f : 0f) - (Input.GetKey(KeyCode.S) ? 1f : 0f);
            float keyRoll = (Input.GetKey(KeyCode.D) ? 1f : 0f) - (Input.GetKey(KeyCode.A) ? 1f : 0f);
            float keyYaw = (Input.GetKey(KeyCode.E) ? 1f : 0f) - (Input.GetKey(KeyCode.Q) ? 1f : 0f);
            float joyRoll = SafeAxis("Horizontal"), joyPitch = -SafeAxis("Vertical");
            float joyYaw = SafeAxis("JoystickYaw");
            if (Mathf.Abs(joyYaw) < deadZone) joyYaw = SafeAxis("JoystickRudder");
            roll = Shape(Mathf.Abs(joyRoll) > deadZone ? joyRoll : (Mathf.Abs(touchRoll) > 0.01f ? touchRoll : keyRoll));
            pitch = Shape(Mathf.Abs(joyPitch) > deadZone ? joyPitch : (Mathf.Abs(touchPitch) > 0.01f ? touchPitch : keyPitch));
            yaw = Shape(Mathf.Abs(joyYaw) > deadZone ? joyYaw : (Mathf.Abs(touchYaw) > 0.01f ? touchYaw : keyYaw));
            float throttleAxis = SafeAxis("Throttle");
            if (Mathf.Abs(throttleAxis) > deadZone) throttle = Mathf.Clamp01((1f - throttleAxis) * 0.5f);
            else
            {
                if (Input.GetKey(KeyCode.LeftShift) || touchThrottleUp) throttle += Time.deltaTime * 0.22f;
                if (Input.GetKey(KeyCode.LeftControl) || touchThrottleDown) throttle -= Time.deltaTime * 0.22f;
                throttle = Mathf.Clamp01(throttle);
            }
            brakes = Input.GetKey(KeyCode.Space) || Input.GetKey(KeyCode.JoystickButton0) || touchBrake;
            gearTogglePressed = Input.GetKeyDown(KeyCode.G) || Input.GetKeyDown(KeyCode.JoystickButton1) || touchGear;
            resetPressed = Input.GetKeyDown(KeyCode.R) || touchReset;
            flapTogglePressed = Input.GetKeyDown(KeyCode.F) || touchFlaps;
            viewTogglePressed = Input.GetKeyDown(KeyCode.V) || touchView;
            if (flapTogglePressed) flaps = flaps >= 0.95f ? 0f : 1f;
            if (Input.GetKeyDown(KeyCode.JoystickButton4)) throttle = Mathf.Clamp01(throttle - 0.05f);
            if (Input.GetKeyDown(KeyCode.JoystickButton5)) throttle = Mathf.Clamp01(throttle + 0.05f);
            touchGear = touchFlaps = touchView = touchReset = false;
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
        private void OnGUI()
        {
            if (!Application.isMobilePlatform && !Input.touchSupported) return;
            float w = Screen.width, h = Screen.height, size = Mathf.Clamp(w * 0.105f, 54f, 86f);
            float gap = size * 0.12f, left = 18f, bottom = h - size * 3f - gap * 2f - 22f;
            GUI.color = new Color(1f, 1f, 1f, 0.82f);
            touchRoll = (GUI.RepeatButton(new Rect(left + size + gap, bottom + size + gap, size, size), "ROLL +") ? 1f : 0f)
                      - (GUI.RepeatButton(new Rect(left, bottom + size + gap, size, size), "ROLL -") ? 1f : 0f);
            touchPitch = (GUI.RepeatButton(new Rect(left + size + gap, bottom, size, size), "PITCH +") ? 1f : 0f)
                       - (GUI.RepeatButton(new Rect(left + size + gap, bottom + (size + gap) * 2f, size, size), "PITCH -") ? 1f : 0f);
            float right = w - size * 2f - gap - 18f;
            touchYaw = (GUI.RepeatButton(new Rect(right + size + gap, bottom + size + gap, size, size), "RUDDER R") ? 1f : 0f)
                     - (GUI.RepeatButton(new Rect(right, bottom + size + gap, size, size), "RUDDER L") ? 1f : 0f);
            touchThrottleUp = GUI.RepeatButton(new Rect(right + size + gap, bottom, size, size), "THR +");
            touchThrottleDown = GUI.RepeatButton(new Rect(right, bottom, size, size), "THR -");
            touchBrake = GUI.RepeatButton(new Rect(right, h - size - 12f, size, size * 0.72f), "BRAKE");
            if (GUI.Button(new Rect(right + size + gap, h - size - 12f, size, size * 0.72f), "GEAR")) touchGear = true;
            if (GUI.Button(new Rect(right, h - size * 1.8f - 18f, size, size * 0.72f), "FLAPS")) touchFlaps = true;
            if (GUI.Button(new Rect(right + size + gap, h - size * 1.8f - 18f, size, size * 0.72f), "VIEW")) touchView = true;
            if (GUI.Button(new Rect(w * 0.5f - size * 0.5f, h - size - 12f, size, size * 0.72f), "RESET")) touchReset = true;
            GUI.color = Color.white;
        }
    }
}