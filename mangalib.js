(function () {
  const SITE_URL = 'https://mangalib.org';
  const API_PRIMARY = 'https://api.cdnlibs.org/api';
  const API_BACKUP = 'https://api2.mangalib.me/api';

  Park.register({
    key: 'mangalib',
    name: 'MangaLib',
    version: '0.0.8',
    minAppVersion: '0.13.6',
    type: 'comic',
    category: 'doujin',
    color: '#E65100',
    icon: SITE_URL + '/favicon.ico',
    description: 'Каталог манги с MangaLib',
    homepage: SITE_URL,
    domains: [
      'mangalib.org', 'mangalib.me', 'api.cdnlibs.org', 'api2.mangalib.me',
      'cover.imglib.info', 'img3.mixlib.me', 'img2.mixlib.me'
    ],
    language: 'ru',
    imageHeaders: {
      Referer: SITE_URL + '/',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
    },
    defaultFeed: 'popular',
    feeds: [
      { key: 'popular', label: 'Популярное' },
      { key: 'latest', label: 'Новинки' }
    ],

    async requestJson(url, params, headers) {
      if (this.http && typeof this.http.json === 'function') {
        return await this.http.json(url, { params, headers });
      }
      const res = await this.http.get(url, { params, headers });
      if (res && res.ok === false) {
        throw Park.error('HTTP', 'HTTP {status}', { status: res.status || 0 });
      }
      const raw = res && typeof res.json === 'function' ? await res.json() : res?.body ?? res;
      return typeof raw === 'string' ? JSON.parse(raw) : raw;
    },

    async apiGet(path, params) {
      const headers = {
        Accept: 'application/json',
        Origin: SITE_URL,
        Referer: SITE_URL + '/',
        'Site-Id': '1',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
      };
      let lastErr = null;
      for (const base of [API_PRIMARY, API_BACKUP]) {
        try {
          const data = await this.requestJson(base + path, params, headers);
          if (data) return data;
        } catch (e) {
          lastErr = e;
        }
      }
      throw lastErr || Park.error('NETWORK', 'MangaLib API недоступен');
    },

    mapItems(list) {
      return (list || []).map(item => {
        const slug = String(item.slug_url || item.id);
        return {
          id: slug,
          title: item.rus_name || item.eng_name || item.name || 'Без названия',
          subtitle: item.eng_name || '',
          cover: item.cover?.default || item.cover?.thumbnail || '',
          url: `${SITE_URL}/ru/manga/${slug}`,
          language: 'ru'
        };
      });
    },

    async feed(key, req) {
      const page = Math.max(1, Number(req?.page) || 1);
      const sort = key === 'latest' ? 'created_at' : 'views';
      const json = await this.apiGet('/manga', { page: String(page), sort_by: sort, 'site_id[]': '1' });
      return {
        items: this.mapItems(json?.data),
        page,
        hasNext: Boolean(json?.links?.next)
      };
    },

    async search(req) {
      const page = Math.max(1, Number(req?.page) || 1);
      const keyword = String(req?.keyword || '').trim();
      if (!keyword) return this.feed('popular', req);
      const json = await this.apiGet('/manga', { page: String(page), q: keyword, 'site_id[]': '1' });
      return {
        items: this.mapItems(json?.data),
        page,
        hasNext: Boolean(json?.links?.next)
      };
    },

    async detail(id) {
      const slug = String(id).trim();
      const [infoRes, chRes] = await Promise.all([
        this.apiGet(`/manga/${slug}`, { 'fields[]': 'summary' }).catch(() => ({ data: {} })),
        this.apiGet(`/manga/${slug}/chapters`).catch(() => ({ data: [] }))
      ]);

      const data = infoRes?.data || {};
      const chaptersRaw = Array.isArray(chRes?.data) ? chRes.data : [];
      const chapters = chaptersRaw.map((ch, i) => {
        const vol = ch.volume ?? 1;
        const num = ch.number ?? (i + 1);
        const name = ch.name ? ` - ${ch.name}` : '';
        return {
          id: `${slug}|${vol}|${num}`,
          title: `Том ${vol} Глава ${num}${name}`.trim(),
          url: `${SITE_URL}/ru/${slug}/read/v${vol}/c${num}`
        };
      });

      return {
        id: slug,
        title: data.rus_name || data.eng_name || data.name || slug,
        subtitle: data.eng_name || '',
        cover: data.cover?.default || data.cover?.thumbnail || '',
        url: `${SITE_URL}/ru/manga/${slug}`,
        description: data.summary || '',
        authors: [],
        language: 'ru',
        tags: [],
        chapters
      };
    },

    async chapter(id) {
      const [slug, volume, number] = String(id).split('|');
      if (!slug || !number) throw Park.error('PARSE', 'Некорректный ID главы');

      const chRes = await this.apiGet(`/manga/${slug}/chapter`, {
        number: String(number),
        volume: String(volume || 1)
      });

      const rawPages = chRes?.data?.pages || chRes?.data?.chapter?.pages || [];
      const baseServer = (chRes?.data?.server || 'https://img3.mixlib.me').replace(/\/$/, '');

      const pages = rawPages
        .map(p => {
          const path = typeof p === 'string' ? p : (p?.url || p?.path || '');
          if (!path) return null;
          return {
            url: path.startsWith('http') ? path : `${baseServer}${path.startsWith('/') ? '' : '/'}${path}`
          };
        })
        .filter(Boolean);

      if (!pages.length) throw Park.error('NOT_FOUND', 'В главе нет страниц');
      return { pages };
    }
  });
})();
