(function () {
  const SITE_URL = 'https://' + 'mangalib.org';
  const API_PRIMARY = 'https://' + 'api.cdnlibs.org/api';
  const API_BACKUP = 'https://' + 'api2.mangalib.me/api';

  Park.register({
    key: 'mangalib',
    name: 'MangaLib',
    version: '0.0.7',
    minAppVersion: '0.13.6',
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

    async apiGet(path, params) {
      const headers = {
        Accept: 'application/json',
        Origin: SITE_URL,
        Referer: SITE_URL + '/',
        'Site-Id': '1',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
      };
      let res = await this.http.get(API_PRIMARY + path, { params, headers });
      if (!res || !res.ok) {
        res = await this.http.get(API_BACKUP + path, { params, headers });
      }
      if (!res || !res.ok) {
        throw Park.error('HTTP', 'HTTP {status}', { params: { status: res?.status || 0 }, status: res?.status || 0 });
      }
      return typeof res.json === 'function' ? res.json() : JSON.parse(String(res.body || '{}'));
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
      const items = this.mapItems(json.data);
      const hasNext = Boolean(json.links?.next);
      return { items, page, hasNext };
    },

    async search(req) {
      const page = Math.max(1, Number(req?.page) || 1);
      const keyword = String(req?.keyword || '').trim();
      if (!keyword) return this.feed('popular', req);

      const json = await this.apiGet('/manga', { page: String(page), q: keyword, 'site_id[]': '1' });
      const items = this.mapItems(json.data);
      const hasNext = Boolean(json.links?.next);
      return { items, page, hasNext };
    },

    async detail(id) {
      const slug = String(id).trim();
      const [infoRes, chRes] = await Promise.all([
        this.apiGet(`/manga/${slug}`, { 'fields[]': 'summary' }).catch(() => ({ data: {} })),
        this.apiGet(`/manga/${slug}/chapters`)
      ]);

      const data = infoRes?.data || {};
      const title = data.rus_name || data.eng_name || data.name || slug;
      const cover = data.cover?.default || data.cover?.thumbnail || '';
      const description = data.summary || '';

      const chaptersRaw = Array.isArray(chRes?.data) ? chRes.data : [];
      const chapters = chaptersRaw.map((ch, i) => {
        const vol = ch.volume ? `Том ${ch.volume} ` : '';
        const num = ch.number !== undefined ? `Глава ${ch.number}` : `Глава ${i + 1}`;
        const name = ch.name ? ` - ${ch.name}` : '';
        return {
          id: `${slug}|${ch.volume || 1}|${ch.number}`,
          title: `${vol}${num}${name}`.trim(),
          url: `${SITE_URL}/ru/${slug}/read/v${ch.volume || 1}/c${ch.number}`
        };
      });

      return {
        id: slug,
        title: title,
        subtitle: data.eng_name || '',
        cover: cover,
        url: `${SITE_URL}/ru/manga/${slug}`,
        description: description,
        authors: [],
        language: 'ru',
        tags: [],
        chapters: chapters
      };
    },

    async chapter(id) {
      const [slug, volume, number] = String(id).split('|');
      const chRes = await this.apiGet(`/manga/${slug}/chapter`, { number: String(number), volume: String(volume) });

      let serverUrl = 'https://' + 'img3.mixlib.me';
      try {
        const constRes = await this.apiGet('/constants', { 'fields[]': 'imageServers' });
        const servers = constRes?.data?.imageServers || [];
        const mainServer = servers.find(s => s.id === 'main' && (s.site_ids || []).includes(1)) || servers[0];
        if (mainServer?.url) {
          serverUrl = mainServer.url.replace(/\/$/, '');
        }
      } catch (e) {}

      const pages = (chRes?.data?.pages || []).map(p => ({
        url: p.url.startsWith('http') ? p.url : `${serverUrl}${p.url.startsWith('/') ? '' : '/'}${p.url}`
      }));

      if (!pages.length) throw Park.error('NOT_FOUND', 'В главе нет страниц');
      return { pages };
    }
  });
})();

Park.enableUpdateSubscriptions(Park.__pending, {
  dimensions: [
    { key: 'search', label: 'Поиск', hint: 'Введите название манги' }
  ]
});
