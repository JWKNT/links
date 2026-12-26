(() => {
  "use strict";

  const PAGE_SIZE = 200;
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const elements = {
    controls: document.querySelector(".controls"),
    retry: document.querySelector("#retry-load"),
    search: document.querySelector("#link-search"),
    category: document.querySelector("#category-select"),
    source: document.querySelector("#source-select"),
    sort: document.querySelector("#sort-select"),
    reset: document.querySelector("#reset-controls"),
    emptyReset: document.querySelector("#empty-reset"),
    list: document.querySelector("#link-list"),
    empty: document.querySelector("#empty-state"),
    status: document.querySelector("#result-status"),
    personal: document.querySelector(".personal-pages"),
    accounts: document.querySelector("#accounts-link"),
    pagination: document.querySelector("#pagination"),
    previous: document.querySelector("#previous-page"),
    next: document.querySelector("#next-page"),
    pageStatus: document.querySelector("#page-status"),
    categoryTemplate: document.querySelector("#category-template"),
    linkTemplate: document.querySelector("#link-template"),
  };

  const state = { links: [], categories: [], query: "", category: "", source: "", sort: "document", page: 1 };
  let renderQueued = false;

  function normalize(value) {
    return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
  }

  function prepare(link, order) {
    let host = "";
    try {
      host = new URL(link.url).hostname.replace(/^www\./, "");
    } catch {
      host = link.url;
    }
    return {
      ...link,
      order,
      host,
      search: normalize(`${link.title} ${link.description} ${link.category} ${link.url}`),
    };
  }

  function visibleLinks(terms) {
    const matches = state.links.filter((link) => {
      if (state.source && link.host !== state.source) return false;
      if (state.category && link.category !== state.category) return false;
      return terms.every((term) => link.search.includes(term));
    });

    const categoryOrder = new Map(state.categories.map((category, index) => [category, index]));
    if (state.sort === "category") {
      matches.sort((a, b) => collator.compare(a.category, b.category) || a.order - b.order);
    } else if (state.sort === "title") {
      matches.sort((a, b) => (categoryOrder.get(a.category) - categoryOrder.get(b.category)) || collator.compare(a.title, b.title));
    } else {
      matches.sort((a, b) => a.order - b.order);
    }
    return matches;
  }

  // Map matches back to the displayed letters. Accents can disappear, and
  // a ligature can expand to several characters in the search index.
  function highlight(node, text, terms) {
    if (!terms.length || !text) {
      node.textContent = text;
      return;
    }
    const key = normalize(text);
    const hits = new Uint8Array(key.length);
    for (const term of terms) {
      for (let i = key.indexOf(term); i >= 0; i = key.indexOf(term, i + term.length)) {
        hits.fill(1, i, i + term.length);
      }
    }
    if (!hits.includes(1)) {
      node.textContent = text;
      return;
    }
    const parts = [];
    let offset = 0;
    for (const [letter] of text.matchAll(/.\p{M}*/gsu)) {
      const end = offset + normalize(letter).length;
      const matched = hits.subarray(offset, end).includes(1);
      if (matched !== parts.at(-1)?.matched) parts.push({ matched, value: "" });
      parts.at(-1).value += letter;
      offset = end;
    }
    for (const { matched, value } of parts) {
      if (!matched) node.append(value);
      else {
        const mark = document.createElement("mark");
        mark.textContent = value;
        node.append(mark);
      }
    }
  }

  function makeEntry(link, terms) {
    const fragment = elements.linkTemplate.content.cloneNode(true);
    const anchor = fragment.querySelector(".link-title");
    anchor.href = link.url;
    highlight(anchor, link.title, terms);
    highlight(fragment.querySelector(".link-description"), link.description, terms);
    highlight(fragment.querySelector(".link-host"), link.host, terms);
    const copy = fragment.querySelector(".link-source button");
    const status = fragment.querySelector(".link-source [role=status]");
    if (navigator.clipboard?.writeText) {
      copy.hidden = false;
      copy.setAttribute("aria-label", "Copy link to " + link.title);
      let timer;
      copy.addEventListener("click", async () => {
        clearTimeout(timer);
        try {
          await navigator.clipboard.writeText(anchor.href);
          copy.textContent = status.textContent = "Copied";
        } catch {
          copy.textContent = status.textContent = "Copy failed";
        }
        timer = setTimeout(() => {
          copy.textContent = "Copy link";
          status.textContent = "";
        }, 2000);
      });
    }
    return fragment;
  }

  function renderNow() {
    renderQueued = false;
    const terms = normalize(state.query).split(/\s+/).filter(Boolean);
    const matches = visibleLinks(terms);
    const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
    state.page = Math.min(state.page, pageCount);
    const start = (state.page - 1) * PAGE_SIZE;
    const pageLinks = matches.slice(start, start + PAGE_SIZE);
    const root = document.createDocumentFragment();
    let activeList = null;
    let activeCategory = null;

    for (const link of pageLinks) {
      if (link.category !== activeCategory) {
        const group = elements.categoryTemplate.content.cloneNode(true);
        highlight(group.querySelector("h2"), link.category, terms);
        activeList = group.querySelector("ol");
        root.append(group);
        activeCategory = link.category;
      }
      activeList.append(makeEntry(link, terms));
    }

    elements.list.replaceChildren(root);
    elements.empty.hidden = matches.length !== 0;
    elements.status.hidden = matches.length === 0;
    elements.status.textContent = matches.length === 0
      ? "0 links"
      : `${matches.length.toLocaleString()} ${matches.length === 1 ? "link" : "links"}${matches.length > PAGE_SIZE ? ` · showing ${(start + 1).toLocaleString()}–${Math.min(start + PAGE_SIZE, matches.length).toLocaleString()}` : ""}`;
    elements.reset.hidden = !state.query && !state.category && !state.source && state.sort === "document";

    elements.pagination.hidden = pageCount <= 1;
    elements.previous.disabled = state.page <= 1;
    elements.next.disabled = state.page >= pageCount;
    elements.pageStatus.textContent = `Page ${state.page.toLocaleString()} of ${pageCount.toLocaleString()}`;
  }

  function requestRender({ resetPage = true } = {}) {
    if (resetPage) state.page = 1;
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(renderNow);
  }

  function resetControls() {
    state.query = "";
    state.source = "";
    state.category = "";
    state.sort = "document";
    elements.search.value = "";
    elements.source.value = "";
    elements.category.value = "";
    elements.sort.value = "document";
    window.JehlpUI?.enhance(elements.category);
    window.JehlpUI?.enhance(elements.sort);
    window.JehlpUI?.enhance(elements.source);
    requestRender();
    elements.search.focus();
  }

  async function load() {
    elements.retry.hidden = true;
    elements.empty.hidden = true;
    elements.status.hidden = false;
    elements.status.textContent = "Loading links…";
    try {
      const response = await fetch("data/links.json");
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      state.categories = Array.isArray(data.categories) ? data.categories : [];
      state.links = Array.isArray(data.links) ? data.links.map(prepare) : [];
      // This describes the loaded collection, not the current filter result.
      // Set it only after success so later input cannot erase a load error.
      elements.empty.querySelector("p").textContent = state.links.length === 0
        ? "No links have been added yet."
        : "No links match this view.";
      elements.emptyReset.hidden = state.links.length === 0;
      elements.controls.hidden = state.links.length === 0;
      elements.personal.hidden = state.links.length !== 0;

      const options = document.createDocumentFragment();
      const counts = new Map();
      for (const link of state.links) counts.set(link.category, (counts.get(link.category) || 0) + 1);
      for (const category of state.categories) {
        const option = document.createElement("option");
        option.value = category;
        option.textContent = `${category} (${(counts.get(category) || 0).toLocaleString()})`;
        options.append(option);
      }
      elements.category.append(options);
      const hosts = new Map();
      for (const { host } of state.links) {
        if (host) hosts.set(host, (hosts.get(host) || 0) + 1);
      }
      if (hosts.size > 1) {
        const options = [...hosts].sort(([a], [b]) => collator.compare(a, b))
          .map(([host, count]) => new Option(`${host} (${count.toLocaleString()})`, host));
        elements.source.append(...options);
        elements.source.closest("label").hidden = false;
        window.JehlpUI?.enhance(elements.source);
      }
      window.JehlpUI?.enhance(elements.category);
      renderNow();
    } catch (error) {
      elements.status.hidden = true;
      elements.personal.hidden = true;
      elements.empty.hidden = false;
      elements.empty.querySelector("p").textContent = `The link collection could not be loaded (${error.message}).`;
      elements.emptyReset.hidden = true;
      elements.retry.hidden = false;
    }
  }

  elements.search.addEventListener("input", () => {
    state.query = elements.search.value;
    requestRender();
  });
  elements.category.addEventListener("change", () => {
    state.category = elements.category.value;
    requestRender();
  });
  elements.source.addEventListener("change", () => {
    state.source = elements.source.value;
    requestRender();
  });
  elements.sort.addEventListener("change", () => {
    state.sort = elements.sort.value;
    requestRender();
  });
  elements.reset.addEventListener("click", resetControls);
  elements.emptyReset.addEventListener("click", resetControls);
  elements.retry.addEventListener("click", async () => {
    await load();
    if (!elements.retry.hidden) elements.retry.focus();
    else if (!elements.controls.hidden) elements.search.focus();
    else elements.accounts.focus();
  });
  elements.previous.addEventListener("click", () => {
    state.page -= 1;
    requestRender({ resetPage: false });
    elements.status.scrollIntoView({ block: "start" });
  });
  elements.next.addEventListener("click", () => {
    state.page += 1;
    requestRender({ resetPage: false });
    elements.status.scrollIntoView({ block: "start" });
  });
  document.addEventListener("keydown", (event) => {
    if (!elements.controls.hidden && (event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === "k") {
      event.preventDefault();
      elements.search.focus();
      elements.search.select();
    } else if (event.key === "Escape" && document.activeElement === elements.search && elements.search.value) {
      elements.search.value = "";
      state.query = "";
      requestRender();
    }
  });

  load();
})();
