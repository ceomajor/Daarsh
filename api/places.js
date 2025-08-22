export default async function handler(req, res) {
  try {
    const apiKey = process.env.YANDEX_SEARCH_API_KEY;
    if (!apiKey) {
      res.status(500).json({ error: 'Missing YANDEX_SEARCH_API_KEY env var' });
      return;
    }

    const { bbox, q } = req.query;
    if (!bbox) {
      res.status(400).json({ error: 'bbox is required: minLon,minLat,maxLon,maxLat' });
      return;
    }

    const bboxArr = String(bbox).split(',').map(Number);
    if (bboxArr.length !== 4 || bboxArr.some(Number.isNaN)) {
      res.status(400).json({ error: 'bbox must be 4 comma-separated numbers' });
      return;
    }

    const queries = (String(q || '').split('|').filter(Boolean));
    if (!queries.length) {
      res.status(400).json({ error: 'q is required: list of queries separated by |' });
      return;
    }

    const fetchPage = async ({ text, skip = 0 }) => {
      const params = new URLSearchParams({
        apikey: apiKey,
        text,
        lang: 'ru_RU',
        type: 'biz',
        bbox: bboxArr.join(','),
        results: '50',
        skip: String(skip)
      });
      const url = `https://search-maps.yandex.ru/v1/?${params.toString()}`;
      const r = await fetch(url);
      if (!r.ok) throw new Error(`Yandex API error: ${r.status}`);
      return r.json();
    };

    const combined = new Map(); // key by company id or coords+name fallback

    for (const text of queries) {
      let skip = 0;
      for (let page = 0; page < 6; page++) { // up to ~300 per query
        const data = await fetchPage({ text, skip });
        const feats = data.features || [];
        for (const f of feats) {
          const props = f.properties || {};
          const meta = props.CompanyMetaData || {};
          const key = meta.id || `${meta.name || props.name}-${(f.geometry && f.geometry.coordinates) ? f.geometry.coordinates.join(',') : Math.random()}`;
          if (!combined.has(key)) combined.set(key, f);
        }
        if (feats.length < 50) break;
        skip += 50;
      }
    }

    const features = [...combined.values()];
    res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=86400');
    res.status(200).json({ type: 'FeatureCollection', features });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Internal error' });
  }
} 