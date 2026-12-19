const FIREBASE_BASE_URL = 'https://pracawbudzetowce-default-rtdb.europe-west1.firebasedatabase.app';

const SOURCE_META = {
    dom: {
        label: 'Dom',
        shortLabel: 'Dom',
        iconClass: 'licon fa-map-marker-alt icon_color_red '
    },
    nabory: {
        label: 'Służba cywilna (rekrutacje.gov.pl)',
        shortLabel: 'Służba',
        iconClass: 'licon fa-map-marker-alt icon_color_blue '
    },
    kultura: {
        label: 'Pracuj w Kulturze (NCK)',
        shortLabel: 'Kultura',
        iconClass: 'licon fa-map-marker-alt icon_color_yellow '
    }
};

const state = {
    allOffers: [],
    sources: { nabory: true, kultura: true },
    onlyNew: false,
    minS1: 0,
    minS2: 0,
    sortBy: 'best',
    mobileView: 'list',
    fetchErrors: { nabory: false, kultura: false }
};

let mapInstance = null;
let markersLayer = null;

function escapeHtml(value) {
    if (value === null || value === undefined) {
        return '';
    }
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function safeHref(url) {
    if (typeof url !== 'string') {
        return '#';
    }
    const trimmed = url.trim();
    return /^https?:\/\//i.test(trimmed) ? trimmed : '#';
}

function numericScore(value) {
    if (value === null || value === undefined || value === '' || Number.isNaN(Number(value))) {
        return null;
    }
    return Math.round(Number(value));
}

function formatScore(value) {
    const n = numericScore(value);
    return n === null ? '—' : String(n);
}

function scoreTierClass(value) {
    const n = numericScore(value);
    if (n === null) return 'score-none';
    if (n >= 60) return 'score-high';
    if (n >= 40) return 'score-mid';
    return 'score-low';
}

function isValidCoords(coords) {
    return (
        Array.isArray(coords) &&
        coords.length >= 2 &&
        typeof coords[0] === 'number' &&
        typeof coords[1] === 'number' &&
        !Number.isNaN(coords[0]) &&
        !Number.isNaN(coords[1])
    );
}

function parseSortableDate(dateStr) {
    if (!dateStr) return Number.MAX_SAFE_INTEGER;
    const ts = Date.parse(dateStr);
    return Number.isNaN(ts) ? Number.MAX_SAFE_INTEGER : ts;
}

function initializeMap() {
    const map = L.map('map').setView([52.2337172, 21.071432235636493], 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(map);
    return map;
}

function createIcon(type, nowy) {
    const meta = SOURCE_META[type] || SOURCE_META.nabory;
    const nowyKlasa = nowy ? 'icon_new' : '';
    return L.divIcon({
        className: `custom-icon icon-${type} ${nowyKlasa}`,
        html: `<i class="fas ${meta.iconClass}"></i>`,
        iconSize: [25, 41],
        iconAnchor: [12, 41]
    });
}

function buildOfferModalBlock(item) {
    const sourceLabel = (SOURCE_META[item.source] && SOURCE_META[item.source].label) || item.source || 'Oferta';
    const score1 = formatScore(item.llm_score);
    const score2 = formatScore(item.llm_score_2);
    const parts = [
        `<div class="modal-offer-block">`,
        `<div class="modal-source-tag modal-source-${escapeHtml(item.source)}">${escapeHtml(sourceLabel)}</div>`,
        `<h6 class="modal-offer-title">${escapeHtml(item.stanowisko || 'Brak nazwy')}</h6>`,
        `<div class="modal-scores">`,
        `  <span class="score-pill ${scoreTierClass(item.llm_score)}">Dopasowanie: <strong>${escapeHtml(score1)}</strong></span>`,
        `  <span class="score-pill ${scoreTierClass(item.llm_score_2)}">Warunki: <strong>${escapeHtml(score2)}</strong></span>`,
        `</div>`,
        `<div class="modal-meta">`,
        `  <div><strong>Urząd / Obszar:</strong> ${escapeHtml(item.urzad || '—')}</div>`,
        `  <div><strong>Dział / Instytucja:</strong> ${escapeHtml(item.dzial || '—')}</div>`,
        `  <div><strong>Miejsce pracy:</strong> ${escapeHtml(item.miejsce_pracy || '—')}</div>`,
        `  <div><strong>Ważne do:</strong> ${escapeHtml(item.waznedo || '—')}</div>`
    ];

    if (item.tryb_pracy || item.wymiar_etatu) {
        const cond = [item.tryb_pracy, item.wymiar_etatu ? `etat ${item.wymiar_etatu}` : null].filter(Boolean).join(', ');
        parts.push(`  <div><strong>Tryb / etat:</strong> ${escapeHtml(cond)}</div>`);
    }
    if (item.wynagrodzenie) {
        parts.push(`  <div><strong>Wynagrodzenie:</strong> ${escapeHtml(item.wynagrodzenie)}</div>`);
    }
    if (item.wyksztalcenie) {
        parts.push(`  <div><strong>Wykształcenie:</strong> ${escapeHtml(item.wyksztalcenie)}</div>`);
    }
    if (item.llm_reason_1) {
        parts.push(`  <div><strong>Uzasadnienie (dopasowanie):</strong> ${escapeHtml(item.llm_reason_1)}</div>`);
    }
    if (item.llm_reason_2) {
        parts.push(`  <div><strong>Uzasadnienie (warunki):</strong> ${escapeHtml(item.llm_reason_2)}</div>`);
    }
    parts.push(`</div>`);

    const href = safeHref(item.adres);
    parts.push(`<a class="btn btn-primary btn-sm mt-2" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">Otwórz ogłoszenie</a>`);
    parts.push(`</div>`);
    return parts.join('\n');
}

function openOfferModal(html) {
    document.getElementById('modalContent').innerHTML = html;
    $('#infoModal').modal('show');
}

function setMobileView(view) {
    state.mobileView = view;
    document.body.setAttribute('data-mobile-view', view);
    document.querySelectorAll('.tab-btn').forEach(btn => {
        const isActive = btn.dataset.view === view;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-selected', String(isActive));
    });
    if (view === 'map' && mapInstance) {
        setTimeout(() => mapInstance.invalidateSize(), 60);
    }
}

function focusOnMap(coords) {
    if (!isValidCoords(coords) || !mapInstance) return;
    if (window.innerWidth <= 900) {
        setMobileView('map');
        setTimeout(() => {
            mapInstance.invalidateSize();
            mapInstance.setView(coords, 15);
        }, 80);
    } else {
        mapInstance.setView(coords, 15);
        document.getElementById('map-section').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
}

function getFilteredOffers() {
    const filtered = state.allOffers.filter(item => {
        if (!state.sources[item.source]) return false;
        if (state.onlyNew && !item.nowy) return false;

        const s1 = numericScore(item.llm_score);
        const s2 = numericScore(item.llm_score_2);
        if (state.minS1 > 0 && (s1 === null || s1 < state.minS1)) return false;
        if (state.minS2 > 0 && (s2 === null || s2 < state.minS2)) return false;
        return true;
    });

    const valOrNeg = v => (v === null ? -1 : v);

    filtered.sort((a, b) => {
        const a1 = valOrNeg(numericScore(a.llm_score));
        const a2 = valOrNeg(numericScore(a.llm_score_2));
        const b1 = valOrNeg(numericScore(b.llm_score));
        const b2 = valOrNeg(numericScore(b.llm_score_2));

        if (state.sortBy === 's1') {
            if (b1 !== a1) return b1 - a1;
            return b2 - a2;
        }
        if (state.sortBy === 's2') {
            if (b2 !== a2) return b2 - a2;
            return b1 - a1;
        }
        if (state.sortBy === 'date') {
            return parseSortableDate(a.waznedo) - parseSortableDate(b.waznedo);
        }
        // 'best': suma obu ocen (Dopasowanie + Warunki), przy remisie wyższe Warunki
        const sumA = a1 + a2;
        const sumB = b1 + b2;
        if (sumB !== sumA) return sumB - sumA;
        if (b2 !== a2) return b2 - a2;
        return parseSortableDate(a.waznedo) - parseSortableDate(b.waznedo);
    });

    return filtered;
}

function displayMarkers(offers) {
    if (!markersLayer) return;
    markersLayer.clearLayers();
    const groupedByCoord = {};

    offers.forEach(item => {
        if (!isValidCoords(item.wspolrzedne)) return;
        const [lat, lng] = item.wspolrzedne;
        const coordKey = `${lat.toFixed(6)}_${lng.toFixed(6)}`;
        if (!groupedByCoord[coordKey]) {
            groupedByCoord[coordKey] = {
                lat,
                lng,
                source: item.source,
                nowy: Boolean(item.nowy),
                blocks: []
            };
        } else if (item.nowy) {
            groupedByCoord[coordKey].nowy = true;
        }
        groupedByCoord[coordKey].blocks.push(buildOfferModalBlock(item));
    });

    Object.values(groupedByCoord).forEach(group => {
        const marker = L.marker([group.lat, group.lng], {
            icon: createIcon(group.source, group.nowy)
        }).addTo(markersLayer);

        marker.on('click', () => {
            openOfferModal(group.blocks.join('<hr>'));
        });
    });
}

function resetFilters() {
    state.sources.nabory = true;
    state.sources.kultura = true;
    state.onlyNew = false;
    state.minS1 = 0;
    state.minS2 = 0;

    document.querySelectorAll('.chip-btn[data-source]').forEach(btn => {
        btn.classList.add('active');
        btn.setAttribute('aria-pressed', 'true');
    });
    const newBtn = document.getElementById('filter-new-btn');
    if (newBtn) {
        newBtn.classList.remove('active');
        newBtn.setAttribute('aria-pressed', 'false');
    }
    document.getElementById('filter-min-s1').value = '0';
    document.getElementById('filter-min-s2').value = '0';
    renderAll();
}

function renderList(offers) {
    const tableBody = document.getElementById('table-body');
    tableBody.innerHTML = '';

    if (!offers.length) {
        const emptyBox = document.createElement('div');
        emptyBox.className = 'table-state';
        if (state.allOffers.length > 0) {
            emptyBox.innerHTML = '<span>Brak ofert dla wybranych filtrów.</span> ';
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn-reset-filters';
            btn.textContent = 'Wyczyść filtry';
            btn.addEventListener('click', resetFilters);
            emptyBox.appendChild(btn);
        } else {
            emptyBox.textContent = 'Brak aktualnych ofert do wyświetlenia.';
        }
        tableBody.appendChild(emptyBox);
        return;
    }

    const fragment = document.createDocumentFragment();

    offers.forEach(item => {
        const row = document.createElement('article');
        row.className = `table-row source-row-${item.source}`;

        // 1. Stanowisko (na mobile: górna lewa część karty)
        const titleCell = document.createElement('div');
        titleCell.className = 'table-cell cell-title';
        if (item.nowy) titleCell.classList.add('a_nowy');

        const dot = document.createElement('span');
        dot.className = `dot dot-${item.source}`;
        dot.title = (SOURCE_META[item.source] && SOURCE_META[item.source].label) || item.source;
        titleCell.appendChild(dot);

        const link = document.createElement('a');
        link.href = safeHref(item.adres);
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = item.stanowisko || 'Brak nazwy';
        titleCell.appendChild(link);
        row.appendChild(titleCell);

        // 2. Ocena 1 (Dopasowanie) — widoczna od razu na karcie mobilnej!
        const s1Cell = document.createElement('div');
        s1Cell.className = 'table-cell cell-s1';
        const s1Pill = document.createElement('span');
        s1Pill.className = `score-pill ${scoreTierClass(item.llm_score)}`;
        s1Pill.innerHTML = `<span class="score-label-mobile">D</span>${escapeHtml(formatScore(item.llm_score))}`;
        s1Pill.title = item.llm_reason_1 || 'Dopasowanie i szansa';
        s1Cell.appendChild(s1Pill);
        row.appendChild(s1Cell);

        // 3. Ocena 2 (Warunki) — widoczna od razu na karcie mobilnej!
        const s2Cell = document.createElement('div');
        s2Cell.className = 'table-cell cell-s2';
        const s2Pill = document.createElement('span');
        s2Pill.className = `score-pill ${scoreTierClass(item.llm_score_2)}`;
        s2Pill.innerHTML = `<span class="score-label-mobile">W</span>${escapeHtml(formatScore(item.llm_score_2))}`;
        s2Pill.title = item.llm_reason_2 || 'Warunki pracy i spokój';
        s2Cell.appendChild(s2Pill);
        row.appendChild(s2Cell);

        // 4. Urząd / Obszar
        const urzadCell = document.createElement('div');
        urzadCell.className = 'table-cell cell-urzad';
        urzadCell.textContent = item.urzad || '—';
        row.appendChild(urzadCell);

        // 5. Dział / Instytucja
        const dzialCell = document.createElement('div');
        dzialCell.className = 'table-cell cell-dzial';
        dzialCell.textContent = item.dzial || '—';
        row.appendChild(dzialCell);

        // 6. Ważne do (+ tryb/etat na mobile)
        const dateCell = document.createElement('div');
        dateCell.className = 'table-cell cell-date';
        const extras = [];
        if (item.waznedo) extras.push(`do ${item.waznedo}`);
        if (item.tryb_pracy && /zdaln|hybryd/i.test(item.tryb_pracy)) {
            extras.push(/zdaln/i.test(item.tryb_pracy) ? 'zdalna' : 'hybryda');
        }
        if (item.wymiar_etatu && item.wymiar_etatu !== '1') {
            extras.push(`etat ${item.wymiar_etatu}`);
        }
        dateCell.textContent = extras.length ? extras.join(' · ') : '—';
        row.appendChild(dateCell);

        // 7. Akcje: szczegóły + pokaż na mapie
        const actionCell = document.createElement('div');
        actionCell.className = 'table-cell cell-actions';

        const infoBtn = document.createElement('button');
        infoBtn.type = 'button';
        infoBtn.className = 'icon-button icon-button-secondary';
        infoBtn.title = 'Szczegóły oferty';
        infoBtn.setAttribute('aria-label', `Szczegóły: ${item.stanowisko || 'oferta'}`);
        infoBtn.innerHTML = '<i class="fas fa-info" aria-hidden="true"></i>';
        infoBtn.addEventListener('click', () => openOfferModal(buildOfferModalBlock(item)));
        actionCell.appendChild(infoBtn);

        if (isValidCoords(item.wspolrzedne)) {
            const mapBtn = document.createElement('button');
            mapBtn.type = 'button';
            mapBtn.className = 'icon-button';
            mapBtn.title = 'Pokaż na mapie';
            mapBtn.setAttribute('aria-label', `Pokaż na mapie: ${item.stanowisko || 'oferta'}`);
            mapBtn.innerHTML = '<i class="fas fa-map-marker-alt" aria-hidden="true"></i>';
            mapBtn.addEventListener('click', () => focusOnMap(item.wspolrzedne));
            actionCell.appendChild(mapBtn);
        }
        row.appendChild(actionCell);

        fragment.appendChild(row);
    });

    tableBody.appendChild(fragment);
}

function updateCountsAndStatus(filteredOffers) {
    const totalNabory = state.allOffers.filter(o => o.source === 'nabory').length;
    const totalKultura = state.allOffers.filter(o => o.source === 'kultura').length;
    const totalNew = state.allOffers.filter(o => Boolean(o.nowy)).length;
    const mappedFiltered = filteredOffers.filter(o => isValidCoords(o.wspolrzedne)).length;

    document.getElementById('count-nabory').textContent = String(totalNabory);
    document.getElementById('count-kultura').textContent = String(totalKultura);
    document.getElementById('count-new').textContent = String(totalNew);
    document.getElementById('tab-list-count').textContent = String(filteredOffers.length);
    document.getElementById('tab-map-count').textContent = String(mappedFiltered);

    const statusEl = document.getElementById('table-status-bar');
    if (statusEl) {
        const notes = [];
        if (state.fetchErrors.nabory) notes.push('błąd pobierania służby cywilnej');
        if (state.fetchErrors.kultura) notes.push('błąd pobierania kultury');
        const extra = notes.length ? ` · ⚠️ ${notes.join(', ')}` : '';
        statusEl.textContent = `Pokazano ${filteredOffers.length} z ${state.allOffers.length} ofert (na mapie: ${mappedFiltered})${extra}`;
    }
}

function renderAll() {
    const filtered = getFilteredOffers();
    updateCountsAndStatus(filtered);
    displayMarkers(filtered);
    renderList(filtered);
}

function bindControls() {
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => setMobileView(btn.dataset.view));
    });

    document.querySelectorAll('.chip-btn[data-source]').forEach(btn => {
        btn.addEventListener('click', () => {
            const src = btn.dataset.source;
            state.sources[src] = !state.sources[src];
            btn.classList.toggle('active', state.sources[src]);
            btn.setAttribute('aria-pressed', String(state.sources[src]));
            renderAll();
        });
    });

    const newBtn = document.getElementById('filter-new-btn');
    newBtn.addEventListener('click', () => {
        state.onlyNew = !state.onlyNew;
        newBtn.classList.toggle('active', state.onlyNew);
        newBtn.setAttribute('aria-pressed', String(state.onlyNew));
        renderAll();
    });

    document.getElementById('filter-min-s1').addEventListener('change', e => {
        state.minS1 = Number(e.target.value) || 0;
        renderAll();
    });

    document.getElementById('filter-min-s2').addEventListener('change', e => {
        state.minS2 = Number(e.target.value) || 0;
        renderAll();
    });

    document.getElementById('sort-by').addEventListener('change', e => {
        state.sortBy = e.target.value || 'best';
        renderAll();
    });
}

async function fetchSourceSafely(nodeName) {
    try {
        const res = await fetch(`${FIREBASE_BASE_URL}/${nodeName}.json`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!data || typeof data !== 'object') {
            return { items: [], error: false };
        }
        const items = Object.values(data)
            .filter(item => item && typeof item === 'object')
            .map(item => ({ ...item, source: nodeName }));
        return { items, error: false };
    } catch (err) {
        console.error(`Nie udało się pobrać węzła ${nodeName}:`, err);
        return { items: [], error: true };
    }
}

document.addEventListener('DOMContentLoaded', async function() {
    bindControls();
    mapInstance = initializeMap();
    markersLayer = L.layerGroup().addTo(mapInstance);
    L.marker([52.2225747, 20.9401911], { icon: createIcon('dom', false) }).addTo(mapInstance);

    const [naboryRes, kulturaRes] = await Promise.all([
        fetchSourceSafely('nabory'),
        fetchSourceSafely('kultura')
    ]);

    state.fetchErrors.nabory = naboryRes.error;
    state.fetchErrors.kultura = kulturaRes.error;

    if (naboryRes.error && kulturaRes.error) {
        document.getElementById('table-status-bar').textContent = 'Błąd połączenia z bazą danych.';
        document.getElementById('table-body').innerHTML =
            '<div class="table-state">Nie udało się pobrać ofert. Odśwież stronę lub spróbuj ponownie później.</div>';
        return;
    }

    state.allOffers = [...naboryRes.items, ...kulturaRes.items];
    renderAll();
});
