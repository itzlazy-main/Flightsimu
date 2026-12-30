using UnityEngine;

namespace Skybound.World
{
    /// <summary>Low-poly, performance-conscious Kerala-scale terrain foundation.
    /// Coordinates are an approximate regional projection, not survey-grade GIS.</summary>
    public sealed class KeralaWorldBuilder : MonoBehaviour
    {
        [Range(40, 180)] public int xSegments = 100;
        [Range(60, 220)] public int zSegments = 190;
        public float worldWidthKm = 240f;
        public float worldLengthKm = 560f;
        public Material landMaterial;
        public Material seaMaterial;

        private void Start() { BuildSea(); BuildTerrain(); BuildCoastalWater(); }

        private void BuildSea()
        {
            GameObject sea = GameObject.CreatePrimitive(PrimitiveType.Plane);
            sea.name = "Arabian Sea";
            sea.transform.position = new Vector3(-120000f, -8f, 0f);
            sea.transform.localScale = new Vector3(28000f, 1f, 42000f);
            sea.GetComponent<Renderer>().material = seaMaterial != null ? seaMaterial : Make(new Color(0.035f, 0.19f, 0.27f));
        }

        private void BuildTerrain()
        {
            Mesh mesh = new Mesh { name = "Kerala regional terrain mesh" };
            mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            Vector3[] vertices = new Vector3[(xSegments + 1) * (zSegments + 1)];
            int[] triangles = new int[xSegments * zSegments * 6];
            Vector2[] uv = new Vector2[vertices.Length];
            float width = worldWidthKm * 1000f, length = worldLengthKm * 1000f;
            Vector3[] airportCenters =
            {
                new Vector3(43700f, 0f, 16800f),
                new Vector3(-4800f, 0f, 126200f),
                new Vector3(100000f, 0f, -168500f)
            };
            for (int z = 0; z <= zSegments; z++)
            for (int x = 0; x <= xSegments; x++)
            {
                float nx = (float)x / xSegments, nz = (float)z / zSegments;
                float wx = (nx - 0.5f) * width;
                float wz = (nz - 0.5f) * length;
                float coast = 10000f - 0.35f * wz + 6500f * Mathf.Sin(wz / 43000f) + 2200f * Mathf.Sin(wz / 13000f);
                float inland = Mathf.InverseLerp(coast, 115000f, wx);
                float hills = Mathf.Max(0f, inland);
                float ridge = Mathf.Exp(-Mathf.Pow((wx - 85000f) / 30000f, 2f));
                float rolling = Mathf.Sin(wx * 0.00011f + wz * 0.00007f) * 90f +
                                Mathf.Sin(wz * 0.00019f) * 42f;
                float mountains = ridge * (850f + 550f * Mathf.Sin(wz * 0.000025f));
                float height = inland <= 0.001f ? -20f : Mathf.Max(0.5f, inland * rolling + mountains * Mathf.Clamp01(inland));
                for (int airport = 0; airport < airportCenters.Length; airport++)
                {
                    float distance = Vector2.Distance(new Vector2(wx, wz), new Vector2(airportCenters[airport].x, airportCenters[airport].z));
                    float flatten = 1f - Mathf.SmoothStep(1800f, 5200f, distance);
                    height = Mathf.Lerp(height, 0.05f, flatten);
                }
                int index = z * (xSegments + 1) + x;
                vertices[index] = new Vector3(wx, height, wz);
                uv[index] = new Vector2(nx * 8f, nz * 12f);
            }
            int t = 0;
            for (int z = 0; z < zSegments; z++)
            for (int x = 0; x < xSegments; x++)
            {
                int a = z * (xSegments + 1) + x, b = a + 1, c = a + xSegments + 1, d = c + 1;
                triangles[t++] = a; triangles[t++] = c; triangles[t++] = b;
                triangles[t++] = b; triangles[t++] = c; triangles[t++] = d;
            }
            mesh.vertices = vertices; mesh.triangles = triangles; mesh.uv = uv; mesh.RecalculateNormals();
            GameObject land = new GameObject("Kerala — Western Ghats to Malabar Coast");
            land.transform.SetParent(transform, false);
            land.AddComponent<MeshFilter>().sharedMesh = mesh;
            land.AddComponent<MeshRenderer>().sharedMaterial = landMaterial != null ? landMaterial : Make(new Color(0.22f, 0.34f, 0.2f));
            land.AddComponent<MeshCollider>().sharedMesh = mesh;
        }

        private void BuildCoastalWater()
        {
            GameObject backwater = GameObject.CreatePrimitive(PrimitiveType.Plane);
            backwater.name = "Kerala backwaters";
            backwater.transform.position = new Vector3(-42000f, 0.1f, 5000f);
            backwater.transform.localScale = new Vector3(1700f, 1f, 2500f);
            backwater.GetComponent<Renderer>().material = seaMaterial != null ? seaMaterial : Make(new Color(0.04f, 0.25f, 0.28f));
        }

        private static Material Make(Color color)
        {
            Shader shader = Shader.Find("Standard");
            if (shader == null) shader = Shader.Find("Universal Render Pipeline/Lit");
            if (shader == null) return null;
            Material material = new Material(shader);
            material.color = color;
            return material;
        }
    }
}
