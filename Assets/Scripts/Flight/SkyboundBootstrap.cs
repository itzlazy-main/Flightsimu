using UnityEngine;

namespace Skybound.Flight
{
    /// <summary>Creates a simple playable physics proving-ground when Play is pressed.</summary>
    public sealed class SkyboundBootstrap : MonoBehaviour
    {
        private FlightModel aircraft;
        private GUIStyle titleStyle;
        private GUIStyle hudStyle;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        private static void CreateIfMissing()
        {
            if (FindObjectOfType<SkyboundBootstrap>() != null) return;
            new GameObject("SKYBOUND Runtime Bootstrap").AddComponent<SkyboundBootstrap>();
        }

        private void Start()
        {
            BuildRunway();
            BuildAircraft();
            BuildCamera();
        }

        private void BuildRunway()
        {
            GameObject ground = GameObject.CreatePrimitive(PrimitiveType.Cube);
            ground.name = "Runway and ground";
            ground.transform.position = new Vector3(0f, -0.6f, 500f);
            ground.transform.localScale = new Vector3(500f, 1f, 1600f);
            ground.GetComponent<Renderer>().material = MakeMaterial(new Color(0.18f, 0.2f, 0.19f));

            GameObject runway = GameObject.CreatePrimitive(PrimitiveType.Cube);
            runway.name = "Runway 09/27 — prototype";
            runway.transform.position = new Vector3(0f, -0.02f, 500f);
            runway.transform.localScale = new Vector3(55f, 0.12f, 1400f);
            runway.GetComponent<Renderer>().material = MakeMaterial(new Color(0.12f, 0.13f, 0.14f));

            for (int i = 0; i < 35; i++)
            {
                GameObject stripe = GameObject.CreatePrimitive(PrimitiveType.Cube);
                stripe.name = "Runway centreline";
                stripe.transform.position = new Vector3(0f, 0.055f, 40f + i * 27f);
                stripe.transform.localScale = new Vector3(1.2f, 0.04f, 12f);
                stripe.GetComponent<Renderer>().material = MakeMaterial(Color.white);
                Destroy(stripe.GetComponent<Collider>());
            }

            RenderSettings.ambientLight = new Color(0.55f, 0.58f, 0.62f);
            RenderSettings.fog = true;
            RenderSettings.fogColor = new Color(0.55f, 0.68f, 0.78f);
            RenderSettings.fogStartDistance = 900f;
            RenderSettings.fogEndDistance = 5000f;
        }

        private void BuildAircraft()
        {
            GameObject plane = new GameObject("SKYBOUND Test Aircraft");
            plane.transform.position = new Vector3(0f, 4f, 80f);
            plane.transform.rotation = Quaternion.identity;

            BoxCollider collider = plane.AddComponent<BoxCollider>();
            collider.center = new Vector3(0f, 0f, 0f);
            collider.size = new Vector3(4f, 2.5f, 17f);
            Rigidbody rb = plane.AddComponent<Rigidbody>();
            rb.mass = 63000f;
            rb.drag = 0.015f;
            rb.angularDamping = 0.15f;
            aircraft = plane.AddComponent<FlightModel>();

            CreatePart(plane.transform, PrimitiveType.Capsule, "Fuselage", new Vector3(0f, 0f, 0f),
                new Vector3(0.85f, 4.8f, 0.85f), Quaternion.Euler(90f, 0f, 0f), new Color(0.8f, 0.84f, 0.88f));
            CreatePart(plane.transform, PrimitiveType.Cube, "Main wing", new Vector3(0f, 0f, 0.1f),
                new Vector3(34f, 0.28f, 3.1f), Quaternion.identity, new Color(0.68f, 0.73f, 0.78f));
            CreatePart(plane.transform, PrimitiveType.Cube, "Horizontal stabilizer", new Vector3(0f, 0.2f, -7f),
                new Vector3(10f, 0.22f, 1.8f), Quaternion.identity, new Color(0.68f, 0.73f, 0.78f));
            CreatePart(plane.transform, PrimitiveType.Cube, "Vertical stabilizer", new Vector3(0f, 1.2f, -7f),
                new Vector3(0.25f, 2.4f, 2f), Quaternion.identity, new Color(0.12f, 0.38f, 0.52f));
            CreatePart(plane.transform, PrimitiveType.Cube, "Left engine", new Vector3(-6f, -0.45f, 0.2f),
                new Vector3(1.5f, 1.5f, 3.4f), Quaternion.identity, new Color(0.28f, 0.3f, 0.32f));
            CreatePart(plane.transform, PrimitiveType.Cube, "Right engine", new Vector3(6f, -0.45f, 0.2f),
                new Vector3(1.5f, 1.5f, 3.4f), Quaternion.identity, new Color(0.28f, 0.3f, 0.32f));
        }

        private static void CreatePart(Transform parent, PrimitiveType type, string partName, Vector3 localPosition,
            Vector3 localScale, Quaternion localRotation, Color color)
        {
            GameObject part = GameObject.CreatePrimitive(type);
            part.name = partName;
            part.transform.SetParent(parent, false);
            part.transform.localPosition = localPosition;
            part.transform.localScale = localScale;
            part.transform.localRotation = localRotation;
            part.GetComponent<Renderer>().material = MakeMaterial(color);
            Collider partCollider = part.GetComponent<Collider>();
            if (partCollider != null) Destroy(partCollider);
        }

        private void BuildCamera()
        {
            Camera cam = Camera.main;
            if (cam == null)
            {
                GameObject cameraObject = new GameObject("Main Camera");
                cam = cameraObject.AddComponent<Camera>();
                cameraObject.tag = "MainCamera";
            }
            cam.fieldOfView = 70f;
            cam.transform.position = new Vector3(0f, 12f, 48f);
            cam.transform.rotation = Quaternion.Euler(8f, 0f, 0f);
            cam.gameObject.AddComponent<ChaseCamera>().target = aircraft.transform;
        }

        private static Material MakeMaterial(Color color)
        {
            Shader shader = Shader.Find("Standard");
            if (shader == null) shader = Shader.Find("Universal Render Pipeline/Lit");
            Material mat = new Material(shader);
            mat.color = color;
            return mat;
        }

        private void OnGUI()
        {
            if (titleStyle == null)
            {
                titleStyle = new GUIStyle(GUI.skin.label) { fontSize = 22, fontStyle = FontStyle.Bold };
                titleStyle.normal.textColor = Color.cyan;
                hudStyle = new GUIStyle(GUI.skin.label) { fontSize = 15 };
                hudStyle.normal.textColor = Color.white;
            }
            GUI.Label(new Rect(20, 15, 400, 32), "SKYBOUND  /  UNITY FLIGHT TEST", titleStyle);
            if (aircraft != null)
            {
                GUI.Label(new Rect(20, 55, 500, 130),
                    $"IAS  {aircraft.IASKnots:000} kt\nALT  {aircraft.AltitudeMeters:0000} m\nMACH  {aircraft.Mach:0.00}\nAOA  {aircraft.AoADegrees:0.0}°   LOAD  {aircraft.LoadFactor:0.00} G\nTHR  {aircraft.Throttle:P0}   GEAR  {(aircraft.GearDown ? "DOWN" : "UP")}", hudStyle);
            }
            GUI.Label(new Rect(20, Screen.height - 35, 900, 25),
                "W/S pitch   A/D roll   Q/E yaw   SHIFT/CTRL throttle   G gear   R reset (coming next)", hudStyle);
        }
    }
}
