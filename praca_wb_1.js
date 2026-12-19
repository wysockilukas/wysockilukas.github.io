const FIREBASE_BASE_URL = 'https://pracawbudzetowce-default-rtdb.europe-west1.firebasedatabase.app';

const SOURCE_META = {
    dom: {
        label: 'Dom',
        iconClass: 'licon fa-map-marker-alt icon_color_red '
    },
    nabory: {
        label: 'Służba cywilna (rekrutacje.gov.pl)',
        iconClass: 'licon fa-map-marker-alt icon_color_blue '
    },
    kultura: {
        label: 'Pracuj w Kulturze (NCK)',
        iconClass: 'licon fa-map-marker-alt icon_color_yellow '
    }
};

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
    if (/^https?:\/\//i.test(trimmed)) {
        return trimmed;
    }
    return '#';
}

function formatScore(value) {
    if (value === null || value === undefined || value === '' || Number.isNaN(Number(value))) {
        return '—';
    }
    return String(Math.round(Number(value)));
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

function initializeMap() {
    const map = L.map('map').setView([52.2337172, 21.071432235636493], 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    return map;
}

function createLegend(counts) {
    const legendContainer = document.querySelector('.legend');
    if (!legendContainer) {
        return;
    }
    legendContainer.innerHTML = '';

    Object.keys(SOURCE_META).forEach(category => {
        const meta = SOURCE_META[category];
        const legendItem = document.createElement('div');
        legendItem.className = 'legend-item';
        legendItem.setAttribute('role', 'button');
        legendItem.setAttribute('tabindex', '0');

        const icon = document.createElement('i');
        icon.className = 'icona_legendy fas ' + meta.iconClass;

        const label = document.createElement('span');
        const countSuffix = category === 'dom' ? '' : ` (${counts[category] || 0})`;
        label.textContent = meta.label + countSuffix;

        legendItem.appendChild(icon);
        legendItem.appendChild(label);

        const toggleVisibility = () => {
            const markers = document.querySelectorAll(`.icon-${category}`);
            if (icon.classList.contains('faded')) {
                icon.classList.remove('faded');
                markers.forEach(marker => { marker.style.display = ''; });
            } else {
                icon.classList.add('faded');
                markers.forEach(marker => { marker.style.display = 'none'; });
            }
        };

        legendItem.addEventListener('click', toggleVisibility);
        legendItem.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                toggleVisibility();
            }
        });

        legendContainer.appendChild(legendItem);
    });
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
        `<strong>Źródło:</strong> ${escapeHtml(sourceLabel)}`,
        `<strong>Stanowisko:</strong> ${escapeHtml(item.stanowisko || 'Brak nazwy')}`,
        `<strong>Urząd / Obszar:</strong> ${escapeHtml(item.urzad || '—')}`,
        `<strong>Dział / Instytucja:</strong> ${escapeHtml(item.dzial || '—')}`,
        `<strong>Miejsce pracy:</strong> ${escapeHtml(item.miejsce_pracy || '—')}`,
        `<strong>Wykształcenie:</strong> ${escapeHtml(item.wyksztalcenie || '—')}`,
        `<strong>Ważne do:</strong> ${escapeHtml(item.waznedo || '—')}`
    ];

    if (item.tryb_pracy || item.wymiar_etatu) {
        const cond = [item.tryb_pracy, item.wymiar_etatu ? `etat ${item.wymiar_etatu}` : null].filter(Boolean).join(', ');
        parts.push(`<strong>Tryb / etat:</strong> ${escapeHtml(cond)}`);
    }
    if (item.wynagrodzenie) {
        parts.push(`<strong>Wynagrodzenie:</strong> ${escapeHtml(item.wynagrodzenie)}`);
    }

    parts.push(`<strong>Ocena AI:</strong> Dopasowanie ${escapeHtml(score1)}/100 · Warunki ${escapeHtml(score2)}/100`);

    if (item.llm_reason_1) {
        parts.push(`<strong>Uzasadnienie (dopasowanie):</strong> ${escapeHtml(item.llm_reason_1)}`);
    }
    if (item.llm_reason_2) {
        parts.push(`<strong>Uzasadnienie (warunki):</strong> ${escapeHtml(item.llm_reason_2)}`);
    }

    const href = safeHref(item.adres);
    parts.push(`<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">Otwórz ogłoszenie</a>`);

    return parts.join('<br>') + '<hr>';
}

function displayMarkers(offers, markersLayer) {
    markersLayer.clearLayers();
    const groupedByCoord = {};

    offers.forEach(item => {
        if (!isValidCoords(item.wspolrzedne)) {
            return;
        }
        const [lat, lng] = item.wspolrzedne;
        const coordKey = `${lat.toFixed(6)}_${lng.toFixed(6)}`;
        if (!groupedByCoord[coordKey]) {
            groupedByCoord[coordKey] = {
                lat,
                lng,
                source: item.source,
                nowy: Boolean(item.nowy),
                html: ''
            };
        } else if (item.nowy) {
            groupedByCoord[coordKey].nowy = true;
        }
        groupedByCoord[coordKey].html += buildOfferModalBlock(item);
    });

    Object.values(groupedByCoord).forEach(group => {
        const marker = L.marker([group.lat, group.lng], {
            icon: createIcon(group.source, group.nowy)
        }).addTo(markersLayer);

        marker.on('click', () => {
            document.getElementById('modalContent').innerHTML = group.html;
            $('#infoModal').modal('show');
        });
    });
}

function parseSortableDate(dateStr) {
    if (!dateStr) {
        return Number.MAX_SAFE_INTEGER;
    }
    const ts = Date.parse(dateStr);
    return Number.isNaN(ts) ? Number.MAX_SAFE_INTEGER : ts;
}

function populateTable(offers, map) {
    const tableBody = document.getElementById('table-body');
    tableBody.innerHTML = '';

    if (!offers.length) {
        tableBody.innerHTML = '<div class="table-state">Brak aktualnych ofert do wyświetlenia.</div>';
        return;
    }

    const sorted = [...offers].sort((a, b) => parseSortableDate(a.waznedo) - parseSortableDate(b.waznedo));

    sorted.forEach(item => {
        const row = document.createElement('div');
        row.classList.add('table-row');

        const urzadCell = document.createElement('div');
        urzadCell.classList.add('table-cell');
        urzadCell.textContent = item.urzad || '—';
        row.appendChild(urzadCell);

        const dzialCell = document.createElement('div');
        dzialCell.classList.add('table-cell');
        dzialCell.textContent = item.dzial || '—';
        row.appendChild(dzialCell);

        const stanowiskoCell = document.createElement('div');
        stanowiskoCell.classList.add('table-cell');
        if (item.nowy) {
            stanowiskoCell.classList.add('a_nowy');
        }
        const link = document.createElement('a');
        link.href = safeHref(item.adres);
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = item.stanowisko || 'Brak nazwy';
        stanowiskoCell.appendChild(link);
        row.appendChild(stanowiskoCell);

        const waznedoCell = document.createElement('div');
        waznedoCell.classList.add('table-cell');
        waznedoCell.textContent = item.waznedo || '—';
        row.appendChild(waznedoCell);

        const score1Text = formatScore(item.llm_score);
        const llmScoreCell = document.createElement('div');
        llmScoreCell.classList.add('table-cell');
        if (score1Text === '—') {
            llmScoreCell.classList.add('score-empty');
            llmScoreCell.title = 'Oczekuje na ocenę AI';
        } else if (item.llm_reason_1) {
            llmScoreCell.title = item.llm_reason_1;
        }
        llmScoreCell.textContent = score1Text;
        row.appendChild(llmScoreCell);

        const score2Text = formatScore(item.llm_score_2);
        const llmScore2Cell = document.createElement('div');
        llmScore2Cell.classList.add('table-cell');
        if (score2Text === '—') {
            llmScore2Cell.classList.add('score-empty');
            llmScore2Cell.title = 'Oczekuje na ocenę AI';
        } else if (item.llm_reason_2) {
            llmScore2Cell.title = item.llm_reason_2;
        }
        llmScore2Cell.textContent = score2Text;
        row.appendChild(llmScore2Cell);

        const actionCell = document.createElement('div');
        actionCell.className = 'table-cell';
        if (isValidCoords(item.wspolrzedne)) {
            const showOnMapIcon = document.createElement('i');
            showOnMapIcon.className = 'fas fa-search-location';
            showOnMapIcon.title = 'Pokaż na mapie';

            const showOnMapBtn = document.createElement('button');
            showOnMapBtn.type = 'button';
            showOnMapBtn.className = 'icon-button';
            showOnMapBtn.setAttribute('aria-label', `Pokaż na mapie: ${item.urzad || item.stanowisko || 'oferta'}`);
            showOnMapBtn.appendChild(showOnMapIcon);
            showOnMapBtn.addEventListener('click', () => {
                map.setView(item.wspolrzedne, 15);
                document.getElementById('map').scrollIntoView({ behavior: 'smooth', block: 'center' });
            });

            actionCell.appendChild(showOnMapBtn);
        } else {
            actionCell.classList.add('score-empty');
            actionCell.textContent = '—';
        }
        row.appendChild(actionCell);

        tableBody.appendChild(row);
    });
}

async function fetchSourceSafely(nodeName) {
    try {
        const res = await fetch(`${FIREBASE_BASE_URL}/${nodeName}.json`);
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }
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
    const map = initializeMap();
    const markersLayer = L.layerGroup().addTo(map);

    L.marker([52.2225747, 20.9401911], { icon: createIcon('dom', false) }).addTo(map);

    const [naboryRes, kulturaRes] = await Promise.all([
        fetchSourceSafely('nabory'),
        fetchSourceSafely('kultura')
    ]);

    const combinedOffers = [...naboryRes.items, ...kulturaRes.items];
    const counts = {
        nabory: naboryRes.items.length,
        kultura: kulturaRes.items.length
    };

    createLegend(counts);

    if (naboryRes.error && kulturaRes.error) {
        document.getElementById('table-body').innerHTML =
            '<div class="table-state">Nie udało się pobrać danych. Odśwież stronę lub spróbuj ponownie później.</div>';
        return;
    }

    displayMarkers(combinedOffers, markersLayer);
    populateTable(combinedOffers, map);

    const hintEl = document.getElementById('table-status-hint');
    if (hintEl) {
        const notes = [];
        if (naboryRes.error) notes.push('błąd pobierania naborów');
        if (kulturaRes.error) notes.push('błąd pobierania kultury');
        const extra = notes.length ? ` (${notes.join(', ')})` : '';
        hintEl.innerHTML = `<i class="fas fa-info-circle" aria-hidden="true"></i> Wyświetlono ${combinedOffers.length} ofert${extra}. Kliknij ikonę, aby przybliżyć lokalizację na mapie.`;
    }
});
