(function () {
  const SITE_URL = 'https://' + 'mangalib.org';
  const API_PRIMARY = 'https://' + 'api.cdnlibs.org/api';
  const API_BACKUP = 'https://' + 'api2.mangalib.me/api';

  Park.register({
    key: 'mangalib',
    name: 'MangaLib',
    version: '0.0.5',
    minAppVersion: '0.9.2',
    type: 'comic',
    category: 'doujin',
    color: '#E65100',
    icon: SITE_URL + '/favicon.ico',
    description: 'Каталог манги с MangaLib',
    homepage: SITE_URL,
    domains: ['mangalib.org', 'mangalib.me', 'api.cdnlibs.org', 'api2.mangalib.me', 'cover.imglib.info', 'img3.mixlib.me', 'img2.mixlib.me'],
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

    async fetchJson(path) {
      const headers = {
        Accept: 'application/json',
        Origin: SITE_URL,
        Referer: SITE_URL + '/',
        'Site-Id': '1',
        'Client-Time-Zone': 'Europe/Moscow',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
      };
      try {
        const text = await this.http.text(API_PRIMARY + path, { headers });
        return JSON.parse(text);
      } catch (e1) {
        try {
          const text = await this.http.text(API_BACKUP + path, { headers });
          return JSON.parse(text);
        } catch (e2) {
          throw Park.error('NETWORK', `Ошибка API (${path}): ${e1.message || e1} | ${e2.message || e2}`);
        }
      }
    },

    mapItems(list) {
      return (list || []).map(item => ({
        id: String(item.slug_url || item.id),
        title: item.rus_name || item.eng_name || item.name || 'Без названия',
        cover: item.cover?.default || item.cover?.thumbnail || '',
        url: `${SITE_URL}/ru/manga/${item.slug_url || item.id}`,
        language: 'ru'
      }));
    },

    async feed(key, req) {
      const page = Math.max(1, Number(req.page) || 1);
      const sort = key === 'latest' ? 'created_at' : 'views';
      const json = await this.fetchJson(`/manga?page=${page}&sort_by=${sort}&site_id[]=1`);
      const items = this.mapItems(json.data);
      const hasNext = Boolean(json.links?.next);
      return { items, page, hasNext };
    },

    async search(req) {
      const page = Math.max(1, Number(req.page) || 1);
      const keyword = String(req.keyword || '').trim();
      if (!keyword) return this.feed('popular', req);

      const json = await this.fetchJson(`/manga?page=${page}&q=${encodeURIComponent(keyword)}&site_id[]=1`);
      const items = this.mapItems(json.data);
      const hasNext = Boolean(json.links?.next);
      return { items, page, hasNext };
    },

    async detail(id) {
      const rawId = String(id).trim();
      const numericId = rawId.split('--')[0];
      let data = {};

      try {
        const infoRes = await this.fetchJson(`/manga/${rawId}?fields[]=summary&fields[]=tags&fields[]=genres&fields[]=authors`);
        data = infoRes.data || {};
      } catch (e) {
        const fallbackRes = await this.fetchJson(`/manga/${numericId}`);
        data = fallbackRes.data || {};
      }

      let chaptersRaw = [];
      try {
        const chRes = await this.fetchJson(`/manga/${rawId}/chapters`);
        chaptersRaw = chRes.data || [];
      } catch (e) {
        const chRes2 = await this.fetchJson(`/manga/${numericId}/chapters`);
        chaptersRaw = chRes2.data || [];
      }

      const title = data.rus_name || data.eng_name || data.name || rawId;
      const cover = data.cover?.default || data.cover?.thumbnail || '';
      const description = data.summary || '';

      const authors = (data.authors || []).map(a => a.name).filter(Boolean);
      const tagList = [...(data.genres || []), ...(data.tags || [])]
        .map(t => t.name)
        .filter(Boolean)
        .map(name => ({ name, keyword: name }));

      const chapters = chaptersRaw.map(ch => {
        const vol = ch.volume ? `Том ${ch.volume} ` : '';
        const num = ch.number ? `Глава ${ch.number}` : '';
        const name = ch.name ? ` - ${ch.name}` : '';
        return {
          id: `${rawId}|${ch.volume || 1}|${ch.number}`,
          title: `${vol}${num}${name}`.trim() || 'Глава',
          url: `${SITE_URL}/ru/${rawId}/read/v${ch.volume || 1}/c${ch.number}`
        };
      });

      return {
        id: rawId,
        title,
        cover,
        url: `${SITE_URL}/ru/manga/${rawId}`,
        description,
        authors,
        language: 'ru',
        tags: tagList.length ? [{ namespace: 'tag', label: 'Теги и жанры', tags: tagList }] : [],
        chapters
      };
    },

    async chapter(id) {
      const [rawSlug, volume, number] = String(id).split('|');
      const numericId = rawSlug.split('--')[0];
      let chRes;
      try {
        chRes = await this.fetchJson(`/manga/${rawSlug}/chapter?number=${number}&volume=${volume}`);
      } catch (e) {
        chRes = await this.fetchJson(`/manga/${numericId}/chapter?number=${number}&volume=${volume}`);
      }

      let serverUrl = 'https://' + 'img3.mixlib.me';
      try {
        const constRes = await this.fetchJson(`/constants?fields[]=imageServers`);
        const servers = constRes.data?.imageServers || [];
        const mainServer = servers.find(s => s.id === 'main' && (s.site_ids || []).includes(1)) || servers[0];
        if (mainServer?.url) {
          serverUrl = mainServer.url.replace(/\/$/, '');
        }
      } catch (e) {}

      const pages = (chRes.data?.pages || []).map(p => ({
        url: p.url.startsWith('http') ? p.url : `${serverUrl}${p.url.startsWith('/') ? '' : '/'}${p.url}`
      }));

      return { pages };
    }
  });
})();
(function () {
  const SITE_URL = 'https://' + 'mangalib.org';
  const API_PRIMARY = 'https://' + 'api.cdnlibs.org/api';
  const API_BACKUP = 'https://' + 'api2.mangalib.me/api';

  Park.register({
    key: 'mangalib',
    name: 'MangaLib',
    version: '0.0.4',
    minAppVersion: '0.9.2',
    type: 'comic',
    category: 'doujin',
    color: '#E65100',
    icon: SITE_URL + '/favicon.ico',
    description: 'Каталог манги с MangaLib',
    homepage: SITE_URL,
    domains: ['mangalib.org', 'mangalib.me', 'api.cdnlibs.org', 'api2.mangalib.me', 'cover.imglib.info', 'img3.mixlib.me', 'img2.mixlib.me'],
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

    async fetchJson(path) {
      const headers = {
        Accept: 'application/json',
        Origin: SITE_URL,
        Referer: SITE_URL + '/',
        'Site-Id': '1',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
      };
      try {
        const text = await this.http.text(API_PRIMARY + path, { headers });
        return JSON.parse(text);
      } catch (e) {
        const text = await this.http.text(API_BACKUP + path, { headers });
        return JSON.parse(text);
      }
    },

    mapItems(list) {
      return (list || []).map(item => ({
        id: String(item.slug_url || item.id),
        title: item.rus_name || item.eng_name || item.name || 'Без названия',
        cover: item.cover?.default || item.cover?.thumbnail || '',
        url: `${SITE_URL}/ru/manga/${item.slug_url || item.id}`,
        language: 'ru'
      }));
    },

    async feed(key, req) {
      const page = Math.max(1, Number(req.page) || 1);
      const sort = key === 'latest' ? 'created_at' : 'views';
      const json = await this.fetchJson(`/manga?page=${page}&sort_by=${sort}&site_id[]=1`);
      const items = this.mapItems(json.data);
      const hasNext = Boolean(json.links?.next);
      return { items, page, hasNext };
    },

    async search(req) {
      const page = Math.max(1, Number(req.page) || 1);
      const keyword = String(req.keyword || '').trim();
      if (!keyword) return this.feed('popular', req);

      const json = await this.fetchJson(`/manga?page=${page}&q=${encodeURIComponent(keyword)}&site_id[]=1`);
      const items = this.mapItems(json.data);
      const hasNext = Boolean(json.links?.next);
      return { items, page, hasNext };
    },

    async detail(id) {
      const slug = encodeURIComponent(String(id));
      let data = {};
      try {
        const infoRes = await this.fetchJson(`/manga/${slug}?fields[]=summary&fields[]=tags&fields[]=genres&fields[]=authors`);
        data = infoRes.data || {};
      } catch (e) {
        const basicRes = await this.fetchJson(`/manga/${slug}`);
        data = basicRes.data || {};
      }

      const chRes = await this.fetchJson(`/manga/${slug}/chapters`);

      const title = data.rus_name || data.eng_name || data.name || String(id);
      const cover = data.cover?.default || data.cover?.thumbnail || '';
      const description = data.summary || '';

      const authors = (data.authors || []).map(a => a.name).filter(Boolean);
      const tagList = [...(data.genres || []), ...(data.tags || [])]
        .map(t => t.name)
        .filter(Boolean)
        .map(name => ({ name, keyword: name }));

      const chapters = (chRes.data || []).map(ch => {
        const vol = ch.volume ? `Том ${ch.volume} ` : '';
        const num = ch.number ? `Глава ${ch.number}` : '';
        const name = ch.name ? ` - ${ch.name}` : '';
        return {
          id: `${id}|${ch.volume || 1}|${ch.number}`,
          title: `${vol}${num}${name}`.trim() || 'Глава',
          url: `${SITE_URL}/ru/${id}/read/v${ch.volume || 1}/c${ch.number}`
        };
      });

      return {
        id: String(id),
        title,
        cover,
        url: `${SITE_URL}/ru/manga/${id}`,
        description,
        authors,
        language: 'ru',
        tags: tagList.length ? [{ namespace: 'tag', label: 'Теги и жанры', tags: tagList }] : [],
        chapters
      };
    },

    async chapter(id) {
      const [rawSlug, volume, number] = String(id).split('|');
      const slug = encodeURIComponent(rawSlug);
      const chRes = await this.fetchJson(`/manga/${slug}/chapter?number=${number}&volume=${volume}`);

      let serverUrl = 'https://' + 'img3.mixlib.me';
      try {
        const constRes = await this.fetchJson(`/constants?fields[]=imageServers`);
        const servers = constRes.data?.imageServers || [];
        const mainServer = servers.find(s => s.id === 'main' && (s.site_ids || []).includes(1)) || servers[0];
        if (mainServer?.url) {
          serverUrl = mainServer.url.replace(/\/$/, '');
        }
      } catch (e) {}

      const pages = (chRes.data?.pages || []).map(p => ({
        url: p.url.startsWith('http') ? p.url : `${serverUrl}${p.url.startsWith('/') ? '' : '/'}${p.url}`
      }));

      return { pages };
    }
  });
})();
