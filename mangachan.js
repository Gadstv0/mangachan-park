(function () {
  Park.register({
    key: 'mangachan',
    name: 'MangaChan',
    version: '0.0.1',
    minAppVersion: '0.9.2',
    type: 'comic',
    category: 'doujin',
    color: '#2B6CB0',
    icon: 'https://manga-chan.me',
    description: 'Каталог манги, маньхуа и додзинси с manga-chan.me',
    homepage: 'https://manga-chan.me',
    domains: ['manga-chan.me', 'imgcover.manga-chan.me', 'img.manga-chan.me'],
    language: 'ru',
    imageHeaders: {
      Referer: 'https://manga-chan.me',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
    },
    defaultFeed: 'latest',
    feeds: [
      { key: 'latest', label: 'Новинки' },
      { key: 'popular', label: 'Популярное' }
    ],

    absUrl(url) {
      if (!url) return '';
      if (url.startsWith('//')) return 'https:' + url;
      if (url.startsWith('/')) return this.homepage + url;
      return url;
    },

    parseCatalog(html) {
      const doc = Park.html.parse(html);
      const items = [];
      for (const row of doc.querySelectorAll('.content_row')) {
        const titleLink = row.querySelector('h2 a[href]');
        const img = row.querySelector('img[src]');
        if (!titleLink) continue;

        const fullUrl = this.absUrl(titleLink.getAttribute('href'));
        const id = fullUrl.replace(this.homepage, '');
        const title = Park.html.text(titleLink).trim();
        const cover = this.absUrl(img?.getAttribute('src') || '');

        if (id && title) {
          items.push({
            id: id,
            title: title,
            cover: cover,
            url: fullUrl,
            language: 'ru'
          });
        }
      }
      const hasNext = Boolean(doc.querySelector('#pagination a:last-child, .navigation a'));
      return { items, hasNext };
    },

    async feed(key, req) {
      const page = Math.max(1, Number(req.page) || 1);
      const offset = (page - 1) * 20;
      const path = key === 'popular' ? '/mostfavorites' : '/manga/new';
      const html = await this.http.text(`${this.homepage}${path}?offset=${offset}`);
      const res = this.parseCatalog(html);
      return { items: res.items, page, hasNext: res.items.length > 0 && res.hasNext };
    },

    async search(req) {
      const page = Math.max(1, Number(req.page) || 1);
      const keyword = String(req.keyword || '').trim();
      if (!keyword) return this.feed('latest', req);

      const url = `${this.homepage}/?do=search&subaction=search&story=${encodeURIComponent(keyword)}&search_start=${page}`;
      const html = await this.http.text(url);
      const res = this.parseCatalog(html);
      return { items: res.items, page, hasNext: res.items.length > 0 && res.hasNext };
    },

    async detail(id) {
      const url = this.absUrl(id);
      const html = await this.http.text(url);
      const doc = Park.html.parse(html);

      const title = Park.html.text(doc.querySelector('a.title_top_a, h1')).trim() || id;
      const cover = this.absUrl(doc.querySelector('img#cover')?.getAttribute('src') || '');
      const description = Park.html.text(doc.querySelector('#description')).trim();

      const authors = [...doc.querySelectorAll('a[href*="/mangaka/"]')]
        .map(el => Park.html.text(el).trim())
        .filter(Boolean);

      const tagList = [...doc.querySelectorAll('a[href*="/tags/"]')]
        .map(el => Park.html.text(el).trim())
        .filter(Boolean)
        .map(name => ({ name, keyword: name }));

      const chapters = [];
      for (const a of doc.querySelectorAll('table.table_cha a[href*="/online/"]')) {
        const chUrl = this.absUrl(a.getAttribute('href'));
        const chId = chUrl.replace(this.homepage, '');
        const chTitle = Park.html.text(a).trim();
        if (chId && chTitle) {
          chapters.push({
            id: chId,
            title: chTitle,
            url: chUrl
          });
        }
      }

      chapters.reverse();

      return {
        id: String(id),
        title,
        cover,
        url,
        description,
        authors,
        language: 'ru',
        tags: tagList.length ? [{ namespace: 'tag', label: 'Теги', tags: tagList }] : [],
        chapters: chapters
      };
    },

    async chapter(id) {
      const url = this.absUrl(id);
      const html = await this.http.text(url);
      const match = html.match(/"fullimg"\s*:\s*(\[[\s\S]*?\])/);
      if (!match) throw Park.error('PARSE', 'Не удалось найти список страниц (fullimg)');

      let urls = [];
      try {
        urls = JSON.parse(match[1]);
      } catch (e) {
        throw Park.error('PARSE', 'Ошибка разбора списка изображений');
      }

      return {
        pages: urls.map(u => ({
          url: this.absUrl(u)
        }))
      };
    }
  });
})();