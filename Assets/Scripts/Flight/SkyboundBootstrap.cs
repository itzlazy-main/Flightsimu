using UnityEngine;
using Skybound.World;

namespace Skybound.Flight
{
    /// <summary>Creates the runtime test world, aircraft, airports, weather and instruments.</summary>
    public sealed class SkyboundBootstrap : MonoBehaviour
    {
        private FlightModel aircraft;
        private KeralaAirports airports;
        private GUIStyle titleStyle, hudStyle, smallStyle;
        private ChaseCamera chaseCamera;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        private static void CreateIfMissing()
        {
            if (FindFirstObjectByType<SkyboundBootstrap>() == null)
                new GameObject("SKYBOUND Runtime Bootstrap").AddComponent<SkyboundBootstrap>();
        }

        private void Start()
        {
            Application.targetFrameRate = 60;
            Physics.defaultSolverIterations = 12;
            Physics.defaultSolverVelocityIterations = 8;
            Time.fixedDeltaTime = 0.01f;

            new GameObject("Kerala Regional World").AddComponent<KeralaWorldBuilder>();
            new GameObject("Weather and Time").AddComponent<WeatherSystem>();
            BuildAircraft();
            airports = new GameObject("Kerala Airport Network").AddComponent<KeralaAirports>();
            airports.aircraft = aircraft.transform;
            airports.Select(KeralaAirports.AirportId.Kochi);
            BuildCamera();
        }

        private void BuildAircraft()
        {
            GameObject plane = new GameObject("SKYBOUND Generic Narrowbody");
            plane.transform.position = new Vector3(43700f, 18f, 16800f);
            plane.transform.rotation = Quaternion.Euler(0f, 270f, 0f);
            BoxCollider fuselageCollider = plane.AddComponent<BoxCollider>();
            fuselageCollider.center = new Vector3(0f, 0f, 0f);
            fuselageCollider.size = new Vector3(4f, 2.6f, 18f);
            Rigidbody rb = plane.AddComponent<Rigidbody>();
            rb.mass = 63000f;
            rb.linearDamping = 0.015f;
            rb.angularDamping = 0.08f;
            plane.AddComponent<FlightControls>();
            LandingGear gear = plane.AddComponent<LandingGear>();
            gear.wheelLocations = new[]
            {
                new Vector3(0f, -1.1f, 5.5f),
                new Vector3(-4.2f, -1.05f, -2.2f),
                new Vector3(4.2f, -1.05f, -2.2f)
            };
            aircraft = plane.AddComponent<FlightModel>();

            CreatePart(plane.transform, PrimitiveType.Capsule, "Fuselage visual", Vector3.zero,
                new Vector3(0.82f, 5.3f, 0.82f), Quaternion.Euler(90f, 0f, 0f), new Color(0.82f, 0.85f, 0.88f));
            CreatePart(plane.transform, PrimitiveType.Cube, "Main wing", new Vector3(0f, 0f, 0.1f),
                new Vector3(35f, 0.28f, 3.2f), Quaternion.identity, new Color(0.68f, 0.73f, 0.78f));
            CreatePart(plane.transform, PrimitiveType.Cube, "Horizontal tail", new Vector3(0f, 0.15f, -7.5f),
                new Vector3(10f, 0.22f, 1.9f), Quaternion.identity, new Color(0.68f, 0.73f, 0.78f));
            CreatePart(plane.transform, PrimitiveType.Cube, "Vertical tail", new Vector3(0f, 1.25f, -7.5f),
                new Vector3(0.25f, 2.5f, 2f), Quaternion.identity, new Color(0.12f, 0.38f, 0.52f));
            CreatePart(plane.transform, PrimitiveType.Cylinder, "Left turbofan", new Vector3(-6f, -0.55f, 0.5f),
                new Vector3(1.1f, 1.7f, 1.1f), Quaternion.Euler(90f, 0f, 0f), new Color(0.24f, 0.27f, 0.3f));
            CreatePart(plane.transform, PrimitiveType.Cylinder, "Right turbofan", new Vector3(6f, -0.55f, 0.5f),
                new Vector3(1.1f, 1.7f, 1.1f), Quaternion.Euler(90f, 0f, 0f), new Color(0.24f, 0.27f, 0.3f));
        }

        private static void CreatePart(Transform parent, PrimitiveType type, string label, Vector3 position,
            Vector3 scale, Quaternion rotation, Color color)
        {
            GameObject part = GameObject.CreatePrimitive(type);
            part.name = label; part.transform.SetParent(parent, false);
            part.transform.localPosition = position; part.transform.localScale = scale; part.transform.localRotation = rotation;
            part.GetComponent<Renderer>().material = MakeMaterial(color);
            Collider collider = part.GetComponent<Collider>();
            if (collider != null) Destroy(collider);
        }

        private void LateUpdate()
        {
            if (aircraft != null && aircraft.GetComponent<FlightControls>().viewTogglePressed && chaseCamera != null)
                chaseCamera.ToggleView();
        }

        private void BuildCamera()
        {
            GameObject cameraObject = new GameObject("Main Camera");
            cameraObject.tag = "MainCamera";
            Camera cam = cameraObject.AddComponent<Camera>();
            cam.fieldOfView = 68f;
            cam.nearClipPlane = 0.2f;
            cam.farClipPlane = 50000f;
            cameraObject.AddComponent<AudioListener>();
            chaseCamera = cameraObject.AddComponent<ChaseCamera>();
            chaseCamera.target = aircraft.transform;
        }

        private static Material MakeMaterial(Color color)
        {
            Shader shader = Shader.Find("Standard");
            if (shader == null) shader = Shader.Find("Universal Render Pipeline/Lit");
            if (shader == null) return null;
            return new Material(shader) { color = color };
        }

        private void OnGUI()
        {
            if (titleStyle == null)
            {
                titleStyle = new GUIStyle(GUI.skin.label) { fontSize = 22, fontStyle = FontStyle.Bold };
                titleStyle.normal.textColor = Color.cyan;
                hudStyle = new GUIStyle(GUI.skin.label) { fontSize = 16, richText = true };
                hudStyle.normal.textColor = Color.white;
                smallStyle = new GUIStyle(GUI.skin.label) { fontSize = 12 };
                smallStyle.normal.textColor = Color.white;
            }

            GUI.Label(new Rect(18, 12, 500, 32), "SKYBOUND  /  KERALA FLIGHT SIMULATOR", titleStyle);
            if (aircraft != null)
            {
                GUI.Box(new Rect(15, 48, 260, 178), "PRIMARY FLIGHT DISPLAY");
                string hud = $"IAS  <b>{aircraft.IASKnots:000}</b> kt\n" +
                    $"ALT  <b>{aircraft.AltitudeMeters:00000}</b> m\n" +
                    $"MACH  {aircraft.Mach:0.000}\n" +
                    $"AOA  {aircraft.AoADegrees:0.0}°\n" +
                    $"SIDESLIP  {aircraft.SideslipDegrees:0.0}°\n" +
                    $"LOAD  {aircraft.LoadFactor:0.00} G\n" +
                    $"V/S  {aircraft.VerticalSpeed:0} ft/min\n" +
                    $"GEAR  {(aircraft.GearDown ? "DOWN" : "UP")}";
                GUI.Label(new Rect(28, 75, 240, 145), hud, hudStyle);
            }
            GUI.Box(new Rect(Screen.width - 290, 130, 270, 110), "AIRPORT / ROUTE");
            GUI.Label(new Rect(Screen.width - 275, 155, 245, 80),
                "1  Kochi  /  VOCI\n2  Kozhikode  /  VOCL\n3  Trivandrum  /  VOTV\nSelect airport buttons above", smallStyle);
            if (GUI.Button(new Rect(Screen.width - 150, Screen.height - 52, 130, 34), chaseCamera != null && chaseCamera.cockpitView ? "CHASE VIEW" : "COCKPIT VIEW") && chaseCamera != null) chaseCamera.ToggleView();
            GUI.Label(new Rect(18, Screen.height - 54, 900, 42),
                "W/S PITCH   A/D ROLL   Q/E RUDDER   SHIFT/CTRL THROTTLE   G GEAR   SPACE BRAKES   R RESET   JOYSTICK + TOUCH SUPPORTED", smallStyle);
        }
    }
}
