(function () {
  const SITE_URL = 'https://' + 'mangalib.org';
  const API_PRIMARY = 'https://' + 'api.cdnlibs.org/api';
  const API_BACKUP = 'https://' + 'api2.mangalib.me/api';

  function extractText(val) {
    if (!val) return '';
    if (typeof val === 'string') return val;
    if (Array.isArray(val)) return val.map(extractText).filter(Boolean).join('\n');
    if (typeof val === 'object') {
      if (typeof val.text === 'string') return val.text;
      if (Array.isArray(val.content)) return val.content.map(extractText).filter(Boolean).join('\n');
      try {
        return JSON.stringify(val);
      } catch (e) {
        return '';
      }
    }
    return String(val);
  }

  function normalizeUrl(raw, baseServer) {
    if (!raw || typeof raw !== 'string') return '';
    const s = raw.trim();
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) return s;
    if (s.startsWith('//')) return 'https:' + s;
    const base = String(baseServer || 'https://img3.mixlib.me').replace(/\/+$/, '');
    return `${base}/${s.replace(/^\/+/, '')}`;
  }

  Park.register({
    key: 'mangalib',
    name: 'MangaLib',
    version: '0.0.12',
    minAppVersion: '0.13.6',
    type: 'comic',
    category: 'doujin',
    color: '#E65100',
    icon: SITE_URL + '/favicon.ico',
    description: 'Каталог манги с MangaLib',
    homepage: SITE_URL,
    domains: [
      'mangalib.org',
      'mangalib.me',
      'api.cdnlibs.org',
      'api2.mangalib.me',
      'cover.imglib.info',
      'img3.mixlib.me',
      'img2.mixlib.me',
      'img4.mixlib.me'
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
        throw new Error('HTTP ' + (res.status || 0) + ' on ' + url);
      }
      const raw = res && typeof res.json === 'function' ? await res.json() : res?.body ?? res;
      if (typeof raw === 'string') {
        try {
          return JSON.parse(raw);
        } catch (e) {
          throw new Error('Non-JSON response from ' + url + ': ' + raw.slice(0, 200));
        }
      }
      return raw;
    },

    async apiGet(path, params) {
      const headers = {
        Accept: 'application/json',
        Origin: SITE_URL,
        Referer: SITE_URL + '/',
        'Site-Id': '1',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
      };
      const errors = [];
      for (const base of [API_PRIMARY, API_BACKUP]) {
        try {
          const data = await this.requestJson(base + path, params, headers);
          if (data) return data;
        } catch (e) {
          errors.push(base + ': ' + (e?.message || String(e)));
        }
      }
      throw new Error(errors.join(' | ') || 'MangaLib API недоступен');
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
      const rawId = String(id || '').trim();
      const slug = rawId.split('|')[0];
      const numericId = (slug.match(/^(\d+)/) || [])[1];
      const candidates = [slug, numericId].filter(Boolean);
      const debugErrors = [];

      let infoData = {};
      for (const key of candidates) {
        try {
          const res = await this.apiGet(`/manga/${encodeURIComponent(key)}`, { 'fields[]': 'summary' });
          const candidateData = res?.data || res;
          if (candidateData && (candidateData.id || candidateData.name || candidateData.rus_name)) {
            infoData = candidateData;
            break;
          }
        } catch (e) {
          debugErrors.push(`info(${key}): ${e?.message || String(e)}`);
        }
      }

      let chaptersRaw = [];
      for (const key of candidates) {
        try {
          const chRes = await this.apiGet(`/manga/${encodeURIComponent(key)}/chapters`);
          const list = chRes?.data ?? chRes;
          if (Array.isArray(list) && list.length) {
            chaptersRaw = list;
            break;
          }
          if (Array.isArray(list?.chapters) && list.chapters.length) {
            chaptersRaw = list.chapters;
            break;
          }
        } catch (e) {
          debugErrors.push(`chapters(${key}): ${e?.message || String(e)}`);
        }
      }

      const chapters = chaptersRaw.map((ch, i) => {
        const vol = ch.volume ?? ch.volume_number ?? 1;
        const num = ch.number ?? ch.chapter_number ?? (i + 1);
        const branchId = ch.branch_id ?? ch.branches?.[0]?.id ?? '';
        const chId = ch.id ?? '';
        const name = ch.name ? ` - ${ch.name}` : '';
        return {
          id: `${slug}|${vol}|${num}|${chId}|${branchId}`,
          title: `Том ${vol} Глава ${num}${name}`.trim(),
          url: `${SITE_URL}/ru/${slug}/read/v${vol}/c${num}`
        };
      });

      const summaryText = extractText(infoData.summary);

      if (!infoData.name && !infoData.rus_name && !infoData.eng_name && !chapters.length) {
        return {
          id: slug,
          title: 'ERR detail: ' + slug,
          subtitle: '',
          cover: '',
          url: `${SITE_URL}/ru/manga/${slug}`,
          description: debugErrors.join('\n') || 'Пустой ответ без деталей ошибки',
          authors: [],
          language: 'ru',
          tags: [],
          chapters: []
        };
      }

      return {
        id: slug,
        title: infoData.rus_name || infoData.eng_name || infoData.name || slug,
        subtitle: infoData.eng_name || '',
        cover: infoData.cover?.default || infoData.cover?.thumbnail || '',
        url: `${SITE_URL}/ru/manga/${slug}`,
        description: summaryText + (debugErrors.length ? '\n\n[DEBUG]\n' + debugErrors.join('\n') : ''),
        authors: [],
        language: 'ru',
        tags: [],
        chapters
      };
    },

    async chapter(id) {
      const [slug, volume, number, chId, branchId] = String(id).split('|');
      if (!slug || !number) throw Park.error('NOT_FOUND', 'Некорректный ID главы');

      const paramVariants = [
        branchId ? { number: String(number), volume: String(volume || 1), branch_id: String(branchId) } : null,
        { number: String(number), volume: String(volume || 1) },
        chId ? { chapter_id: String(chId) } : null
      ].filter(Boolean);

      let chRes = null;
      const errors = [];
      for (const params of paramVariants) {
        try {
          chRes = await this.apiGet(`/manga/${encodeURIComponent(slug)}/chapter`, params);
          if (chRes?.data) break;
        } catch (e) {
          errors.push(e?.message || String(e));
        }
      }

      if (!chRes?.data) {
        throw Park.error('NETWORK', 'Не удалось загрузить главу: ' + (errors.join(' | ') || 'пустой ответ'));
      }

      let serverUrl = 'https://' + 'img3.mixlib.me';
      try {
        const constRes = await this.apiGet('/constants', { 'fields[]': 'imageServers' });
        const servers = constRes?.data?.imageServers || [];
        const mainServer = servers.find(s => s.id === 'main' && (s.site_ids || []).includes(1)) || servers[0];
        if (mainServer?.url) {
          serverUrl = String(mainServer.url).replace(/\/+$/, '');
        }
      } catch (e) {}

      const d = chRes.data;
      const rawPages = Array.isArray(d.pages)
        ? d.pages
        : Array.isArray(d.chapter?.pages)
          ? d.chapter.pages
          : Array.isArray(d.images)
            ? d.images
            : [];

      const baseServer = normalizeUrl(d.server || d.attachments?.[0]?.url || serverUrl, serverUrl);

      const pages = rawPages
        .map((p, idx) => {
          const rawPath = typeof p === 'string'
            ? p
            : (p?.url || p?.path || p?.src || p?.image || '');
          const url = normalizeUrl(rawPath, baseServer);
          if (!url) return null;

          const item = { url };
          if (typeof p === 'object' && p !== null) {
            if (typeof p.width === 'number' && p.width > 0) item.width = p.width;
            if (typeof p.height === 'number' && p.height > 0) item.height = p.height;
          }
          item.index = idx;
          return item;
        })
        .filter(Boolean);

      if (!pages.length) {
        const keys = d && typeof d === 'object' ? Object.keys(d).join(',') : typeof d;
        throw Park.error('PARSE', `Empty pages (slug=${slug}, vol=${volume}, num=${number}, branch=${branchId || '-'}, keys=${keys})`);
      }

      return { pages };
    }
  });
})();

Park.enableUpdateSubscriptions(Park.__pending, {
  dimensions: [
    { key: 'search', label: 'Поиск', hint: 'Введите название манги' }
  ]
});
