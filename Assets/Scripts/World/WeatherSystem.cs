using UnityEngine;

namespace Skybound.World
{
    /// <summary>Deterministic local wind field and simple time-of-day lighting driver.</summary>
    public sealed class WeatherSystem : MonoBehaviour
    {
        public static WeatherSystem Instance { get; private set; }
        [Range(0f, 1f)] public float cloudCoverage = 0.35f;
        [Range(0f, 1f)] public float precipitation;
        [Range(0f, 24f)] public float timeOfDay = 14f;
        public Vector3 windFrom = new Vector3(-1f, 0f, -0.25f);
        [Range(0f, 35f)] public float windSpeedKnots = 8f;
        [Range(0f, 1f)] public float turbulence = 0.12f;
        private Light sun;
        private readonly System.Collections.Generic.List<Transform> cloudPuffs = new System.Collections.Generic.List<Transform>();

        private void Awake()
        {
            Instance = this;
            GameObject sunObject = new GameObject("SKYBOUND Sun");
            sun = sunObject.AddComponent<Light>();
            sun.type = LightType.Directional;
            sun.intensity = 1.1f;
            BuildCloudDeck();
        }

        private void Update()
        {
            if (Input.GetKeyDown(KeyCode.T)) timeOfDay = (timeOfDay + 1f) % 24f;
            if (Input.GetKeyDown(KeyCode.C)) cloudCoverage = cloudCoverage >= 0.8f ? 0.1f : cloudCoverage + 0.25f;
            if (Input.GetKeyDown(KeyCode.LeftBracket)) windSpeedKnots = Mathf.Max(0f, windSpeedKnots - 2f);
            if (Input.GetKeyDown(KeyCode.RightBracket)) windSpeedKnots = Mathf.Min(35f, windSpeedKnots + 2f);
            float angle = (timeOfDay / 24f) * 360f - 90f;
            sun.transform.rotation = Quaternion.Euler(angle, 155f, 0f);
            float daylight = Mathf.Clamp01(Mathf.Sin((timeOfDay - 6f) / 12f * Mathf.PI));
            sun.intensity = Mathf.Lerp(0.04f, 1.25f, daylight) * (1f - cloudCoverage * 0.45f);
            RenderSettings.ambientLight = Color.Lerp(new Color(0.08f, 0.1f, 0.18f), new Color(0.58f, 0.62f, 0.68f), daylight);
            RenderSettings.fog = true;
            RenderSettings.fogColor = Color.Lerp(new Color(0.12f, 0.16f, 0.23f), new Color(0.58f, 0.7f, 0.78f), daylight);
            RenderSettings.fogDensity = 0.000015f + cloudCoverage * 0.000025f;
        }

        private void BuildCloudDeck()
        {
            Shader shader = Shader.Find("Standard");
            if (shader == null) return;
            Material cloud = new Material(shader);
            cloud.color = new Color(0.92f, 0.95f, 1f, 0.55f);
            cloud.SetFloat("_Mode", 3f); cloud.SetInt("_SrcBlend", (int)UnityEngine.Rendering.BlendMode.SrcAlpha);
            cloud.SetInt("_DstBlend", (int)UnityEngine.Rendering.BlendMode.OneMinusSrcAlpha);
            cloud.SetInt("_ZWrite", 0); cloud.DisableKeyword("_ALPHATEST_ON");
            cloud.EnableKeyword("_ALPHABLEND_ON"); cloud.DisableKeyword("_ALPHAPREMULTIPLY_ON");
            cloud.renderQueue = 3000;
            System.Random random = new System.Random(41);
            for (int i = 0; i < 32; i++)
            {
                GameObject puff = GameObject.CreatePrimitive(PrimitiveType.Sphere);
                puff.name = "Procedural cumulus cloud";
                puff.transform.position = new Vector3((float)random.NextDouble() * 220000f - 110000f, 2200f + (float)random.NextDouble() * 2600f, (float)random.NextDouble() * 340000f - 170000f);
                float size = 900f + (float)random.NextDouble() * 1800f;
                puff.transform.localScale = new Vector3(size * 1.8f, size * 0.28f, size);
                puff.GetComponent<Renderer>().material = cloud;
                Destroy(puff.GetComponent<Collider>());
                cloudPuffs.Add(puff.transform);
            }
        }

        public Vector3 WindAt(Vector3 position, float time)
        {
            Vector3 direction = windFrom.sqrMagnitude > 0.01f ? windFrom.normalized : Vector3.forward;
            float speed = windSpeedKnots * 0.514444f;
            float gust = 1f + turbulence * (Mathf.Sin(time * 0.31f + position.x * 0.0007f) * 0.45f +
                                               Mathf.Sin(time * 0.73f + position.z * 0.0004f) * 0.25f);
            float vertical = turbulence * 1.8f * Mathf.Sin(time * 0.9f + position.x * 0.001f);
            return direction * speed * gust + Vector3.up * vertical;
        }

        private void OnDestroy() { if (Instance == this) Instance = null; }
    }
}
