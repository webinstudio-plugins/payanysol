const BASE_URL = "https://pro-api.coingecko.com/api/v3";
const cache = new Map();

function getApiKey() {
  const key = process.env.COINGECKO_PRO_API_KEY;
  if (!key) {
    throw new Error("Missing COINGECKO_PRO_API_KEY environment variable.");
  }
  return key.trim();
}

export async function cgFetch(path, ttlMs = 30_000) {
  const now = Date.now();
  const hit = cache.get(path);
  if (hit && now - hit.ts < ttlMs) {
    return {
      data: hit.data,
      cached: true,
      fetchedAt: new Date(hit.ts).toISOString(),
      endpoint: path,
    };
  }

  const url = `${BASE_URL}${path}`;
  const res = await fetch(url, {
    headers: {
      "x-cg-pro-api-key": getApiKey(),
      accept: "application/json",
    },
  });

  if (!res.ok) {
    const snippet = (await res.text().catch(() => "")).slice(0, 200);
    throw new Error(`CoinGecko Pro API ${res.status} on ${path}: ${snippet}`);
  }

  const data = await res.json();
  cache.set(path, { data, ts: now });
  return {
    data,
    cached: false,
    fetchedAt: new Date(now).toISOString(),
    endpoint: path,
  };
}
