using UnityEngine;

namespace Skybound.World
{
    public sealed class KeralaAirports : MonoBehaviour
    {
        public enum AirportId { Kochi, Kozhikode, Thiruvananthapuram }
        public AirportId selected = AirportId.Kochi;
        public Transform aircraft;

        private static readonly string[] names =
        {
            "Cochin International (VOCI)",
            "Calicut International (VOCL)",
            "Thiruvananthapuram International (VOTV)"
        };

        // Approximate regional projection from published airport coordinates; local origin 10N, 76E.
        private static readonly Vector3[] positions =
        {
            new Vector3(43700f, 0f, 16800f),
            new Vector3(-4800f, 0f, 126200f),
            new Vector3(100000f, 0f, -168500f)
        };
        private static readonly float[] headings = { 270f, 100f, 140f };

        private void Start()
        {
            for (int i = 0; i < names.Length; i++) BuildAirport(i);
        }

        private void Update()
        {
            if (Input.GetKeyDown(KeyCode.Alpha1)) Select(AirportId.Kochi);
            if (Input.GetKeyDown(KeyCode.Alpha2)) Select(AirportId.Kozhikode);
            if (Input.GetKeyDown(KeyCode.Alpha3)) Select(AirportId.Thiruvananthapuram);
        }

        public void Select(AirportId id)
        {
            selected = id;
            if (aircraft == null) return;

            int index = Mathf.Clamp((int)id, 0, positions.Length - 1);
            Vector3 spawn = positions[index] + Vector3.up * 1.93f;
            Quaternion heading = Quaternion.Euler(0f, headings[index], 0f);
            Skybound.Flight.FlightModel model = aircraft.GetComponent<Skybound.Flight.FlightModel>();
            if (model != null)
            {
                model.SetSpawnPose(spawn, heading);
            }
            else
            {
                aircraft.SetPositionAndRotation(spawn, heading);
                Rigidbody body = aircraft.GetComponent<Rigidbody>();
                if (body != null)
                {
                    body.linearVelocity = Vector3.zero;
                    body.angularVelocity = Vector3.zero;
                }
            }
        }

        private void BuildAirport(int index)
        {
            GameObject airport = new GameObject(names[index]);
            airport.transform.position = positions[index];
            airport.transform.rotation = Quaternion.Euler(0f, headings[index], 0f);
            Create(airport.transform, "Runway", new Vector3(0f, 0.1f, 0f), new Vector3(45f, 0.2f, 3200f), new Color(0.12f, 0.13f, 0.14f));
            Create(airport.transform, "Taxiway", new Vector3(75f, 0.08f, -450f), new Vector3(18f, 0.16f, 1500f), new Color(0.2f, 0.21f, 0.2f));
            Create(airport.transform, "Terminal", new Vector3(150f, 8f, -700f), new Vector3(100f, 16f, 65f), new Color(0.56f, 0.59f, 0.61f));
            Create(airport.transform, "Hangar", new Vector3(-100f, 12f, -850f), new Vector3(65f, 24f, 85f), new Color(0.35f, 0.4f, 0.44f));
            Create(airport.transform, "Apron", new Vector3(85f, 0.09f, -420f), new Vector3(260f, 0.15f, 320f), new Color(0.24f, 0.25f, 0.26f));
            Create(airport.transform, "Runway threshold north", new Vector3(0f, 0.24f, 1540f), new Vector3(32f, 0.06f, 4f), Color.white);
            Create(airport.transform, "Runway threshold south", new Vector3(0f, 0.24f, -1540f), new Vector3(32f, 0.06f, 4f), Color.white);

            for (int i = 0; i < 16; i++)
            {
                float z = -1450f + i * 190f;
                Create(airport.transform, "Runway edge light L", new Vector3(-25f, 0.35f, z), new Vector3(0.8f, 0.5f, 0.8f), new Color(0.3f, 0.8f, 1f));
                Create(airport.transform, "Runway edge light R", new Vector3(25f, 0.35f, z), new Vector3(0.8f, 0.5f, 0.8f), new Color(0.3f, 0.8f, 1f));
            }
            for (int i = 0; i < 9; i++)
                Create(airport.transform, "Apron stand " + (i + 1), new Vector3(80f + (i % 3) * 34f, 0.12f, -250f - (i / 3) * 55f),
                    new Vector3(26f, 0.12f, 42f), new Color(0.28f, 0.29f, 0.3f));
        }

        private static void Create(Transform parent, string label, Vector3 pos, Vector3 scale, Color color)
        {
            GameObject go = GameObject.CreatePrimitive(PrimitiveType.Cube);
            go.name = label;
            go.transform.SetParent(parent, false);
            go.transform.localPosition = pos;
            go.transform.localScale = scale;
            Renderer renderer = go.GetComponent<Renderer>();
            Shader shader = Shader.Find("Standard");
            if (shader != null) renderer.material = new Material(shader) { color = color };
        }

        private void OnGUI()
        {
            GUI.Box(new Rect(Screen.width - 290, 15, 270, 105), "AIRPORT SELECT");
            for (int i = 0; i < names.Length; i++)
                if (GUI.Button(new Rect(Screen.width - 275, 42 + i * 24, 240, 22), names[i] + "  [" + (i + 1) + "]"))
                    Select((AirportId)i);
        }
    }
}