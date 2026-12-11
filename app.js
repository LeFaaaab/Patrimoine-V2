const CATEGORIES = ['PEA', 'Crypto', 'Livrets', 'Épargne salariale', 'Immobilier'];
const POCKET_CATEGORIES = ['PEA']; // Les sous-poches servent uniquement au PEA ; les autres catégories gèrent directement leurs actifs individuels.

function supportsPockets(cat) {
    return POCKET_CATEGORIES.includes(cat);
}

let state = {
    privacyMode: false,
    activeFilters: [...CATEGORIES, 'Crédits'],
    globalTargets: { 'PEA': 70, 'Crypto': 10, 'Livrets': 10, 'Épargne salariale': 10, 'Immobilier': 0 },
    pockets: [],
    assets: [],
    dcaHistory: [],
    loans: [],
    snapshots: []
};

let evoChart = null, allocChart = null, currentTab = 'dashboard';

function initUI() {
    document.getElementById('global-actions').innerHTML = `
        <button onclick="togglePrivacy()" id="btn-privacy" title="Mode discret" class="p-2 bg-slate-800 hover:bg-slate-700 rounded-lg border border-slate-700 text-slate-300"><i class="fa-solid fa-eye"></i></button>
        <button onclick="exportData()" title="Exporter JSON" class="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-lg border border-slate-700 text-xs font-medium"><i class="fa-solid fa-download mr-1"></i>Exporter</button>
        <label title="Importer JSON" class="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-lg border border-slate-700 text-xs font-medium cursor-pointer"><i class="fa-solid fa-upload mr-1"></i>Importer<input type="file" accept=".json" class="hidden" onchange="importData(event)"></label>
    `;
    document.getElementById('snapshot-btn-container').innerHTML = `<button onclick="takeSnapshot()" class="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-medium"><i class="fa-solid fa-camera mr-1"></i>Figer l'instantané du jour</button>`;
    document.getElementById('target-btn-container').innerHTML = `<button onclick="openModal('targets')" class="text-xs bg-slate-800 hover:bg-slate-700 px-2.5 py-1 rounded border border-slate-600 text-blue-400"><i class="fa-solid fa-sliders mr-1"></i>Définir les % cibles</button>`;
    document.getElementById('assets-toolbar').innerHTML = `
        <div class="flex flex-wrap gap-2">
            <button onclick="openModal('rebalance')" class="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-sm font-semibold shadow"><i class="fa-solid fa-wand-magic-sparkles mr-1"></i>Où investir ce mois-ci ?</button>
            <button onclick="openModal('pocket')" class="px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-sm"><i class="fa-solid fa-folder-plus text-blue-400 mr-1"></i>+ Sous-poche PEA</button>
            <button onclick="openModal('asset')" class="px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-sm"><i class="fa-solid fa-plus text-emerald-400 mr-1"></i>+ Actif / ETF / Crypto</button>
            <button onclick="openModal('dca')" class="px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-sm"><i class="fa-solid fa-coins text-amber-400 mr-1"></i>+ Versement (DCA)</button>
        </div>
        <button onclick="refreshPrices()" id="btn-refresh" class="px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-sm text-blue-400"><i class="fa-solid fa-arrows-rotate mr-1"></i>Actualiser les cours</button>
    `;
    document.getElementById('loan-btn-container').innerHTML = `<button onclick="openModal('loan')" class="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-medium"><i class="fa-solid fa-plus mr-1"></i>Ajouter un crédit</button>`;
}

function loadState() {
    const saved = localStorage.getItem('patrimoineProV2');
    if (saved) { try { state = JSON.parse(saved); } catch (e) {} }
}

function saveState() {
    localStorage.setItem('patrimoineProV2', JSON.stringify(state));
    renderAll();
}

function formatEUR(val) {
    return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(val || 0);
}

function calculateRemainingLoan(loan) {
    const start = new Date(loan.startDate);
    const now = new Date();
    let months = (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
    if (now.getDate() < loan.day) months--;
    if (months <= 0) return loan.amount;

    let rem = loan.amount;
    const r = (loan.rate / 100) / 12;
    for (let i = 0; i < months; i++) {
        if (rem <= 0) break;
        rem -= (loan.monthly - (rem * r));
    }
    return Math.max(0, rem);
}

function switchTab(tab) {
    currentTab = tab;
    document.getElementById('view-dashboard').classList.toggle('hidden', tab !== 'dashboard');
    document.getElementById('view-assets').classList.toggle('hidden', tab !== 'assets');
    renderNav();
    if (tab === 'dashboard') renderCharts();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderNav() {
    document.getElementById('main-nav').innerHTML = `
        <button onclick="switchTab('dashboard')" class="px-4 py-1.5 rounded-md text-sm font-medium transition ${currentTab === 'dashboard' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'}"><i class="fa-solid fa-border-all mr-1"></i>Vue globale</button>
        <button onclick="switchTab('assets')" class="px-4 py-1.5 rounded-md text-sm font-medium transition ${currentTab === 'assets' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'}"><i class="fa-solid fa-wallet mr-1"></i>Actifs</button>
    `;

    const mobileNav = document.getElementById('mobile-nav');
    if (mobileNav) {
        mobileNav.className = 'md:hidden fixed bottom-0 inset-x-0 bg-[#11182c]/95 backdrop-blur border-t border-slate-800 z-40 grid grid-cols-2 pb-[env(safe-area-inset-bottom)]';
        mobileNav.innerHTML = `
            <button onclick="switchTab('dashboard')" class="py-2.5 flex flex-col items-center justify-center gap-1 text-xs font-medium transition ${currentTab === 'dashboard' ? 'text-blue-400' : 'text-slate-400 hover:text-slate-200'}">
                <i class="fa-solid fa-border-all text-lg ${currentTab === 'dashboard' ? 'text-blue-400' : 'text-slate-400'}"></i>
                <span>Vue globale</span>
            </button>
            <button onclick="switchTab('assets')" class="py-2.5 flex flex-col items-center justify-center gap-1 text-xs font-medium transition ${currentTab === 'assets' ? 'text-blue-400' : 'text-slate-400 hover:text-slate-200'}">
                <i class="fa-solid fa-wallet text-lg ${currentTab === 'assets' ? 'text-blue-400' : 'text-slate-400'}"></i>
                <span>Actifs</span>
            </button>
        `;
    }
}

function togglePrivacy() {
    state.privacyMode = !state.privacyMode;
    document.querySelectorAll('.sensitive').forEach(el => el.classList.toggle('blur-sensitive', state.privacyMode));
}

function renderAll() {
    renderNav();
    renderFilters();
    renderKPIs();
    renderAllocationTable();
    renderCharts();
    renderAssets();
    renderLoans();
    renderDCA();
    if (state.privacyMode) document.querySelectorAll('.sensitive').forEach(el => el.classList.add('blur-sensitive'));
}

function renderFilters() {
    const all = [...CATEGORIES, 'Crédits'];
    const isAll = state.activeFilters.length === all.length;
    let html = `<button onclick="toggleFilter('ALL')" class="px-3 py-1 rounded-full text-xs font-medium border ${isAll ? 'bg-blue-600 border-blue-500 text-white' : 'bg-slate-800 border-slate-700 text-slate-400'}">Tout afficher</button>`;
    all.forEach(c => {
        const act = state.activeFilters.includes(c);
        html += `<button onclick="toggleFilter('${c}')" class="px-3 py-1 rounded-full text-xs font-medium border ${act ? 'bg-slate-700 border-blue-500/50 text-white' : 'bg-slate-900 border-slate-800 text-slate-500'}">${c}</button>`;
    });
    document.getElementById('category-filters').innerHTML = html;
}

function toggleFilter(cat) {
    const all = [...CATEGORIES, 'Crédits'];
    if (cat === 'ALL') state.activeFilters = state.activeFilters.length === all.length ? [] : [...all];
    else state.activeFilters = state.activeFilters.includes(cat) ? state.activeFilters.filter(x => x !== cat) : [...state.activeFilters, cat];
    saveState();
}

function renderKPIs() {
    let inv = 0, gross = 0, debt = 0;
    const fees = state.dcaHistory.reduce((s, d) => s + (parseFloat(d.fees) || 0), 0);
    state.assets.forEach(a => {
        if (state.activeFilters.includes(a.category)) {
            inv += parseFloat(a.invested) || 0;
            gross += (parseFloat(a.qty) * parseFloat(a.price)) || 0;
        }
    });
    if (state.activeFilters.includes('Crédits')) state.loans.forEach(l => debt += calculateRemainingLoan(l));

    const net = gross - debt;
    const perf = gross - inv;
    const pct = inv > 0 ? (perf / inv) * 100 : 0;

    document.getElementById('kpi-container').innerHTML = `
        <div class="bg-darkcard p-5 rounded-xl border border-slate-700">
            <p class="text-slate-400 text-xs uppercase font-semibold">Valeur Investie Totale</p>
            <p class="text-2xl font-bold mt-1 sensitive">${formatEUR(inv)}</p>
            <p class="text-xs text-slate-400 mt-1">Dont ${formatEUR(fees)} de frais enregistrés</p>
        </div>
        <div class="bg-darkcard p-5 rounded-xl border border-slate-700">
            <p class="text-slate-400 text-xs uppercase font-semibold">Patrimoine Net Actuel</p>
            <p class="text-2xl font-bold mt-1 text-blue-400 sensitive">${formatEUR(net)}</p>
            <p class="text-xs text-slate-400 mt-1 sensitive">Actifs bruts : ${formatEUR(gross)} | Dettes : ${formatEUR(debt)}</p>
        </div>
        <div class="bg-darkcard p-5 rounded-xl border border-slate-700">
            <p class="text-slate-400 text-xs uppercase font-semibold">Performance Globale</p>
            <div class="flex items-baseline gap-2 mt-1">
                <p class="text-2xl font-bold sensitive ${perf >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${perf >= 0 ? '+' : ''}${formatEUR(perf)}</p>
                <span class="px-2 py-0.5 rounded text-xs font-bold ${perf >= 0 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'}">${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%</span>
            </div>
            <p class="text-xs text-slate-400 mt-1">Plus-value latente sur actifs filtrés</p>
        </div>
    `;
}

function renderAllocationTable() {
    let gross = 0;
    const totals = {};
    CATEGORIES.forEach(c => totals[c] = 0);
    state.assets.forEach(a => { const v = a.qty * a.price; totals[a.category] += v; gross += v; });

    let rows = CATEGORIES.map(c => {
        const val = totals[c];
        const real = gross > 0 ? (val / gross) * 100 : 0;
        const target = state.globalTargets[c] || 0;
        const diff = val - (gross * (target / 100));
        return `
            <tr class="border-t border-slate-800 hover:bg-slate-800/40">
                <td class="p-3 font-medium">${c}</td>
                <td class="p-3 text-right sensitive">${formatEUR(val)}</td>
                <td class="p-3 text-right font-semibold">${real.toFixed(1)}%</td>
                <td class="p-3 text-right text-slate-400">${target.toFixed(1)}%</td>
                <td class="p-3 text-right sensitive font-medium ${diff >= 0 ? 'text-emerald-400' : 'text-amber-400'}">${diff >= 0 ? '+' : ''}${formatEUR(diff)}</td>
            </tr>
        `;
    }).join('');

    document.getElementById('allocation-table-container').innerHTML = `
        <table class="w-full text-left text-sm">
            <thead class="bg-slate-900/50 text-slate-400 text-xs uppercase">
                <tr><th class="p-3">Catégorie</th><th class="p-3 text-right">Valeur</th><th class="p-3 text-right">% Réel</th><th class="p-3 text-right">% Cible</th><th class="p-3 text-right">Écart (€)</th></tr>
            </thead>
            <tbody>${rows}</tbody>
        </table>
    `;
}

function renderCharts() {
    const ctx1 = document.getElementById('evolutionChart');
    if (ctx1) {
        if (evoChart) evoChart.destroy();
        evoChart = new Chart(ctx1, {
            type: 'line',
            data: {
                labels: state.snapshots.map(s => s.date),
                datasets: [{ label: 'Patrimoine Net (€)', data: state.snapshots.map(s => s.netWorth), borderColor: '#3b82f6', backgroundColor: 'rgba(59,130,246,0.1)', fill: true, tension: 0.3 }]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: '#94a3b8' } }, y: { ticks: { color: '#94a3b8' } } } }
        });
    }

    const ctx2 = document.getElementById('allocationChart');
    if (ctx2) {
        if (allocChart) allocChart.destroy();
        const gross = state.assets.reduce((s, a) => s + (a.qty * a.price), 0);
        const realData = CATEGORIES.map(c => gross > 0 ? ((state.assets.filter(a => a.category === c).reduce((s, a) => s + (a.qty * a.price), 0) / gross) * 100).toFixed(1) : 0);
        allocChart = new Chart(ctx2, {
            type: 'bar',
            data: {
                labels: CATEGORIES,
                datasets: [
                    { label: '% Réel', data: realData, backgroundColor: '#3b82f6', borderRadius: 4 },
                    { label: '% Cible', data: CATEGORIES.map(c => state.globalTargets[c] || 0), backgroundColor: '#475569', borderRadius: 4 }
                ]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: '#cbd5e1' } } }, scales: { x: { ticks: { color: '#94a3b8' } }, y: { ticks: { color: '#94a3b8' }, max: 100 } } }
        });
    }
}

function takeSnapshot() {
    const gross = state.assets.reduce((s, a) => s + (a.qty * a.price), 0);
    const debt = state.loans.reduce((s, l) => s + calculateRemainingLoan(l), 0);
    const today = new Date().toISOString().split('T')[0];
    const idx = state.snapshots.findIndex(s => s.date === today);
    if (idx >= 0) state.snapshots[idx].netWorth = gross - debt;
    else state.snapshots.push({ date: today, netWorth: gross - debt });
    saveState();
    alert(`Instantané enregistré (${today}) : ${formatEUR(gross - debt)}`);
}

function renderAssetRows(list) {
    const rows = list.map(a => {
        const val = a.qty * a.price;
        const perf = val - a.invested;
        const pct = a.invested > 0 ? (perf / a.invested) * 100 : 0;
        return `<tr class="border-t border-slate-800/60">
            <td class="py-2 font-medium">${a.name} ${a.ticker ? `<span class="text-[10px] bg-slate-800 px-1.5 py-0.5 rounded text-slate-400">${a.ticker}</span>` : ''}</td>
            <td class="py-2 text-right sensitive">${a.qty}</td>
            <td class="py-2 text-right sensitive">${formatEUR(a.price)} <button onclick="editPrice('${a.id}')" class="text-blue-400 ml-1"><i class="fa-solid fa-pen text-[10px]"></i></button></td>
            <td class="py-2 text-right sensitive text-slate-400">${formatEUR(a.invested)}</td>
            <td class="py-2 text-right font-bold sensitive">${formatEUR(val)}</td>
            <td class="py-2 text-right sensitive ${perf >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${perf >= 0 ? '+' : ''}${pct.toFixed(1)}%</td>
            <td class="py-2 text-right"><button onclick="delItem('assets','${a.id}')" class="text-slate-500 hover:text-rose-400"><i class="fa-solid fa-trash"></i></button></td>
        </tr>`;
    }).join('');
    return `<div class="overflow-x-auto"><table class="w-full text-left text-xs"><thead class="text-slate-400"><tr><th class="pb-1">Actif</th><th class="pb-1 text-right">Qté</th><th class="pb-1 text-right">Cours</th><th class="pb-1 text-right">Investi</th><th class="pb-1 text-right">Valeur</th><th class="pb-1 text-right">Perf.</th><th class="pb-1 text-right"></th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderAssets() {
    let html = '';
    CATEGORIES.forEach(cat => {
        const catAssets = state.assets.filter(a => a.category === cat);
        const catTotal = catAssets.reduce((s, a) => s + (a.qty * a.price), 0);
        const usePockets = supportsPockets(cat);

        html += `<div class="bg-darkcard rounded-xl border border-slate-700 overflow-hidden">
            <div class="bg-slate-800/80 p-4 border-b border-slate-700 flex justify-between items-center">
                <div class="flex items-center gap-3">
                    <h3 class="font-bold text-base">${cat}</h3>
                    <span class="text-xs bg-blue-500/20 text-blue-400 px-2.5 py-0.5 rounded-full font-semibold">Objectif Global : ${state.globalTargets[cat] || 0}%</span>
                </div>
                <span class="font-bold text-blue-400 sensitive">${formatEUR(catTotal)}</span>
            </div>
            <div class="p-4 space-y-4">`;

        if (usePockets) {
            const catPockets = state.pockets.filter(p => p.category === cat);
            if (catPockets.length === 0) {
                html += `<p class="text-xs text-slate-500">Aucune sous-poche PEA créée. Cliquez sur « + Sous-poche PEA » pour répartir votre PEA (ex: MSCI World, Émergents).</p>`;
            }
            catPockets.forEach(p => {
                const pAssets = catAssets.filter(a => a.pocketId === p.id);
                const pVal = pAssets.reduce((s, a) => s + (a.qty * a.price), 0);
                const pRealPct = catTotal > 0 ? (pVal / catTotal) * 100 : 0;

                html += `<div class="border border-slate-700 rounded-lg bg-slate-900/40 p-3 space-y-3">
                    <div class="flex flex-wrap justify-between items-center gap-2 border-b border-slate-800 pb-2">
                        <div class="flex items-center gap-2">
                            <span class="font-semibold text-sm"><i class="fa-solid fa-folder-open text-blue-400 mr-1.5"></i>${p.name}</span>
                            <span class="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300">Réel : <strong>${pRealPct.toFixed(1)}%</strong> / Cible : <strong>${p.targetPct}%</strong></span>
                        </div>
                        <div class="flex items-center gap-3">
                            <span class="text-sm font-bold sensitive">${formatEUR(pVal)}</span>
                            <button onclick="delItem('pockets','${p.id}')" class="text-slate-500 hover:text-rose-400 text-xs"><i class="fa-solid fa-trash"></i></button>
                        </div>
                    </div>`;
                if (pAssets.length > 0) html += renderAssetRows(pAssets);
                html += `</div>`;
            });

            const unpocketed = catAssets.filter(a => !a.pocketId || !catPockets.some(p => p.id === a.pocketId));
            if (unpocketed.length > 0) {
                html += `<div class="border border-slate-700/70 rounded-lg bg-slate-900/30 p-3 space-y-2">
                    <p class="text-xs font-semibold text-slate-400">Autres lignes ${cat}</p>
                    ${renderAssetRows(unpocketed)}
                </div>`;
            }
        } else {
            if (catAssets.length > 0) {
                html += renderAssetRows(catAssets);
            } else {
                html += `<p class="text-xs text-slate-500">Aucun actif enregistré dans ${cat}. Cliquez sur « + Actif / ETF / Crypto » pour ajouter directement votre ligne (ex: BTC, ETH, Livret A...).</p>`;
            }
        }

        html += `</div></div>`;
    });
    document.getElementById('assets-container').innerHTML = html;
}

function renderLoans() {
    document.getElementById('loans-container').innerHTML = state.loans.map(l => {
        const rem = calculateRemainingLoan(l);
        const prog = Math.min(100, Math.max(0, ((l.amount - rem) / l.amount) * 100));
        return `<div class="bg-slate-900/50 border border-slate-700 p-3 rounded-lg space-y-2">
            <div class="flex justify-between items-center">
                <div>
                    <h4 class="font-bold text-sm">${l.name} <span class="text-xs text-slate-400 font-normal">(${l.rate}% | Prélèvement le ${l.day})</span></h4>
                    <p class="text-xs text-slate-400">Emprunté : <span class="sensitive">${formatEUR(l.amount)}</span> | Mensualité : <span class="sensitive">${formatEUR(l.monthly)}</span></p>
                </div>
                <div class="text-right flex items-center gap-3">
                    <div>
                        <p class="text-xs text-slate-400">Capital restant dû</p>
                        <p class="font-bold text-rose-400 sensitive">${formatEUR(rem)} <span class="text-[10px] text-emerald-400">(${prog.toFixed(0)}% remboursé)</span></p>
                    </div>
                    <button onclick="delItem('loans','${l.id}')" class="text-slate-500 hover:text-rose-400"><i class="fa-solid fa-trash"></i></button>
                </div>
            </div>
            <div class="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden"><div class="bg-emerald-500 h-full" style="width:${prog}%"></div></div>
        </div>`;
    }).join('') || `<p class="text-xs text-slate-500">Aucun crédit enregistré.</p>`;
}

function renderDCA() {
    const grouped = {};
    [...state.dcaHistory].sort((a, b) => new Date(b.date) - new Date(a.date)).forEach(d => {
        const [y, m] = d.date.split('-');
        if (!grouped[y]) grouped[y] = {};
        if (!grouped[y][m]) grouped[y][m] = [];
        grouped[y][m].push(d);
    });

    let html = '';
    Object.keys(grouped).sort((a, b) => b - a).forEach(y => {
        let yTot = 0, yFees = 0;
        Object.values(grouped[y]).forEach(arr => arr.forEach(i => { yTot += i.amount; yFees += i.fees; }));
        html += `<div class="border border-slate-700 rounded-lg overflow-hidden">
            <div class="bg-slate-800 px-4 py-2 flex justify-between items-center text-sm font-bold">
                <span>Année ${y}</span>
                <span class="sensitive text-blue-400">Total : ${formatEUR(yTot)} <span class="text-xs text-slate-400 font-normal">(Frais : ${formatEUR(yFees)})</span></span>
            </div><div class="p-3 space-y-3 bg-slate-900/30">`;

        Object.keys(grouped[y]).sort((a, b) => b - a).forEach(m => {
            const items = grouped[y][m];
            const mTot = items.reduce((s, i) => s + i.amount, 0);
            html += `<div>
                <div class="flex justify-between text-xs font-semibold text-slate-300 border-b border-slate-800 pb-1 mb-2">
                    <span>Mois ${m}/${y}</span><span class="sensitive">${formatEUR(mTot)}</span>
                </div><div class="space-y-1">`;
            items.forEach(i => {
                const asset = state.assets.find(a => a.id === i.assetId);
                html += `<div class="flex justify-between items-center text-xs text-slate-400 py-1">
                    <span>${i.date} - <strong class="text-slate-200">${asset ? asset.name : 'Actif'}</strong> (${i.qty} parts)</span>
                    <div class="flex items-center gap-3">
                        <span class="sensitive text-slate-200">${formatEUR(i.amount)} <span class="text-[10px] text-slate-500">(frais: ${formatEUR(i.fees)})</span></span>
                        <button onclick="delItem('dcaHistory','${i.id}')" class="text-slate-600 hover:text-rose-400"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                </div>`;
            });
            html += `</div></div>`;
        });
        html += `</div></div>`;
    });
    document.getElementById('dca-history-container').innerHTML = html || `<p class="text-xs text-slate-500">Aucun versement enregistré.</p>`;
}

async function refreshPrices() {
    const btn = document.getElementById('btn-refresh');
    btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-1"></i>Actualisation...`;

    const cryptos = state.assets.filter(a => a.type === 'crypto' && a.ticker);
    if (cryptos.length > 0) {
        try {
            const ids = cryptos.map(c => c.ticker.toLowerCase().trim()).join(',');
            const res = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=eur`);
            const data = await res.json();
            cryptos.forEach(c => { if (data[c.ticker.toLowerCase().trim()]?.eur) c.price = data[c.ticker.toLowerCase().trim()].eur; });
        } catch (e) {}
    }

    const etfs = state.assets.filter(a => a.type === 'etf' && a.ticker);
    for (const etf of etfs) {
        try {
            const url = `https://query1.finance.yahoo.com/v8/finance/chart/${etf.ticker.trim()}?interval=1d&range=1d`;
            const res = await fetch(`https://api.allorigins.win/get?url=${encodeURIComponent(url)}`);
            const json = await res.json();
            const price = JSON.parse(json.contents).chart.result[0].meta.regularMarketPrice;
            if (price) etf.price = price;
        } catch (e) {}
    }
    saveState();
    btn.innerHTML = `<i class="fa-solid fa-check text-emerald-400 mr-1"></i>Cours à jour`;
    setTimeout(() => btn.innerHTML = `<i class="fa-solid fa-arrows-rotate mr-1"></i>Actualiser les cours`, 2000);
}

function editPrice(id) {
    const a = state.assets.find(x => x.id === id);
    const val = prompt(`Nouveau cours ou solde (€) pour ${a.name} :`, a.price);
    if (val !== null && !isNaN(parseFloat(val))) { a.price = parseFloat(val); saveState(); }
}

function delItem(key, id) {
    if (confirm('Confirmer la suppression ?')) { state[key] = state[key].filter(x => x.id !== id); saveState(); }
}

function closeModal() { document.getElementById('modals-root').innerHTML = ''; }

function openModal(type) {
    let content = '';
    if (type === 'targets') {
        const inputs = CATEGORIES.map(c => `<div class="flex justify-between items-center"><label class="text-sm">${c}</label><input type="number" data-cat="${c}" value="${state.globalTargets[c] || 0}" class="t-inp w-24 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-right text-sm"></div>`).join('');
        content = `<h3 class="font-bold text-lg mb-3">Objectifs Globaux (%)</h3><div class="space-y-2">${inputs}</div>
        <div class="flex justify-end gap-2 mt-4"><button onclick="closeModal()" class="px-3 py-1.5 bg-slate-800 rounded text-sm">Annuler</button><button onclick="saveTargets()" class="px-3 py-1.5 bg-blue-600 rounded text-sm font-medium">Enregistrer</button></div>`;
    } else if (type === 'pocket') {
        const opts = POCKET_CATEGORIES.map(c => `<option value="${c}">${c}</option>`).join('');
        content = `<h3 class="font-bold text-lg mb-3">Nouvelle Sous-poche PEA</h3><p class="text-xs text-slate-400 mb-3">Les sous-poches permettent de répartir votre PEA (ex: MSCI World, Émergents).</p><form onsubmit="submitPocket(event)" class="space-y-3">
            <div><label class="text-xs text-slate-400">Catégorie</label><select id="p-cat" class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1">${opts}</select></div>
            <div><label class="text-xs text-slate-400">Nom (ex: MSCI World)</label><input type="text" id="p-name" required class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"></div>
            <div><label class="text-xs text-slate-400">% cible dans la catégorie</label><input type="number" id="p-pct" required min="1" max="100" class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"></div>
            <div class="flex justify-end gap-2 pt-2"><button type="button" onclick="closeModal()" class="px-3 py-1.5 bg-slate-800 rounded text-sm">Annuler</button><button type="submit" class="px-3 py-1.5 bg-blue-600 rounded text-sm">Créer</button></div></form>`;
    } else if (type === 'asset') {
        const opts = CATEGORIES.map(c => `<option value="${c}">${c}</option>`).join('');
        content = `<h3 class="font-bold text-lg mb-3">Ajouter un Actif</h3><form onsubmit="submitAsset(event)" class="space-y-3">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div><label class="text-xs text-slate-400">Catégorie</label><select id="a-cat" onchange="fillPocketOpts()" class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1">${opts}</select></div>
                <div id="a-poc-wrapper"><label class="text-xs text-slate-400">Sous-poche PEA</label><select id="a-poc" class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"></select></div>
            </div>
            <div><label class="text-xs text-slate-400">Nom de l'actif (ex: Bitcoin, Amundi CW8)</label><input type="text" id="a-name" required class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"></div>
            <div><label class="text-xs text-slate-400">Type</label><select id="a-type" class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"><option value="etf">ETF / Action (Yahoo)</option><option value="crypto">Crypto (CoinGecko)</option><option value="manual">Manuel (Livret / Immo)</option></select></div>
            <div><label class="text-xs text-slate-400">Ticker (ex: CW8.PA, bitcoin)</label><input type="text" id="a-tick" class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"></div>
            <div class="grid grid-cols-3 gap-2">
                <div><label class="text-xs text-slate-400">Quantité</label><input type="number" step="any" id="a-qty" value="1" required class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"></div>
                <div><label class="text-xs text-slate-400">Cours/Solde (€)</label><input type="number" step="any" id="a-prc" required class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"></div>
                <div><label class="text-xs text-slate-400">Investi (€)</label><input type="number" step="any" id="a-inv" required class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"></div>
            </div>
            <div class="flex justify-end gap-2 pt-2"><button type="button" onclick="closeModal()" class="px-3 py-1.5 bg-slate-800 rounded text-sm">Annuler</button><button type="submit" class="px-3 py-1.5 bg-emerald-600 rounded text-sm">Ajouter</button></div></form>`;
    } else if (type === 'dca') {
        const opts = state.assets.map(a => `<option value="${a.id}">${a.name} (${a.category})</option>`).join('');
        content = `<h3 class="font-bold text-lg mb-3">Enregistrer un Versement (DCA)</h3><form onsubmit="submitDCA(event)" class="space-y-3">
            <div><label class="text-xs text-slate-400">Actif</label><select id="d-ast" required class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1">${opts}</select></div>
            <div class="grid grid-cols-2 gap-2">
                <div><label class="text-xs text-slate-400">Date</label><input type="date" id="d-date" value="${new Date().toISOString().split('T')[0]}" required class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"></div>
                <div><label class="text-xs text-slate-400">Nb de parts</label><input type="number" step="any" id="d-qty" required class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"></div>
            </div>
            <div class="grid grid-cols-2 gap-2">
                <div><label class="text-xs text-slate-400">Montant investi (€ - Optionnel)</label><input type="number" step="any" id="d-amt" placeholder="Auto si vide" class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"></div>
                <div><label class="text-xs text-slate-400">Montant des frais (€)</label><input type="number" step="any" id="d-fee" value="0" required class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"></div>
            </div>
            <div class="flex justify-end gap-2 pt-2"><button type="button" onclick="closeModal()" class="px-3 py-1.5 bg-slate-800 rounded text-sm">Annuler</button><button type="submit" class="px-3 py-1.5 bg-amber-600 rounded text-sm">Valider</button></div></form>`;
    } else if (type === 'loan') {
        content = `<h3 class="font-bold text-lg mb-3">Ajouter un Crédit</h3><form onsubmit="submitLoan(event)" class="space-y-3">
            <div><label class="text-xs text-slate-400">Nom du crédit</label><input type="text" id="l-name" required class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"></div>
            <div class="grid grid-cols-2 gap-2">
                <div><label class="text-xs text-slate-400">Montant emprunté (€)</label><input type="number" step="any" id="l-amt" required class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"></div>
                <div><label class="text-xs text-slate-400">Taux annuel (%)</label><input type="number" step="any" id="l-rate" required class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"></div>
            </div>
            <div class="grid grid-cols-2 gap-2">
                <div><label class="text-xs text-slate-400">Mensualité (€)</label><input type="number" step="any" id="l-mon" required class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"></div>
                <div><label class="text-xs text-slate-400">Jour prélèvement (1-28)</label><input type="number" min="1" max="28" id="l-day" value="5" required class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"></div>
            </div>
            <div><label class="text-xs text-slate-400">Date de départ</label><input type="date" id="l-start" required class="w-full bg-slate-900 border border-slate-700 rounded p-2 text-sm mt-1"></div>
            <div class="flex justify-end gap-2 pt-2"><button type="button" onclick="closeModal()" class="px-3 py-1.5 bg-slate-800 rounded text-sm">Annuler</button><button type="submit" class="px-3 py-1.5 bg-rose-600 rounded text-sm">Enregistrer</button></div></form>`;
    } else if (type === 'rebalance') {
        content = `<h3 class="font-bold text-lg mb-2">Simulateur d'Investissement</h3><p class="text-xs text-slate-400 mb-3">Saisissez le montant à investir pour combler vos écarts d'allocation.</p>
        <div class="flex gap-2 mb-4"><input type="number" id="reb-amt" placeholder="Ex: 500" class="flex-1 bg-slate-900 border border-slate-700 rounded p-2 text-sm"><button onclick="runRebalance()" class="px-4 py-2 bg-blue-600 rounded text-sm font-semibold">Calculer</button></div>
        <div id="reb-res" class="space-y-2 max-h-60 overflow-y-auto"></div>
        <div class="flex justify-end mt-4"><button onclick="closeModal()" class="px-3 py-1.5 bg-slate-800 rounded text-sm">Fermer</button></div>`;
    }

    document.getElementById('modals-root').innerHTML = `<div class="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4"><div class="bg-darkcard border border-slate-700 rounded-xl max-w-md w-full p-5">${content}</div></div>`;
    if (type === 'asset') fillPocketOpts();
}

function fillPocketOpts() {
    const cat = document.getElementById('a-cat').value;
    const wrapper = document.getElementById('a-poc-wrapper');
    const select = document.getElementById('a-poc');
    if (!supportsPockets(cat)) {
        if (wrapper) wrapper.classList.add('hidden');
        if (select) { select.innerHTML = ''; select.required = false; }
        return;
    }
    if (wrapper) wrapper.classList.remove('hidden');
    if (select) {
        select.required = true;
        const list = state.pockets.filter(p => p.category === cat);
        select.innerHTML = list.map(p => `<option value="${p.id}">${p.name} (${p.targetPct}%)</option>`).join('') || `<option value="">Créez d'abord une sous-poche PEA</option>`;
    }
}

function saveTargets() {
    let sum = 0;
    document.querySelectorAll('.t-inp').forEach(i => sum += parseFloat(i.value) || 0);
    if (sum !== 100) return alert('Le total doit faire 100% (actuellement ' + sum + '%)');
    document.querySelectorAll('.t-inp').forEach(i => state.globalTargets[i.dataset.cat] = parseFloat(i.value) || 0);
    closeModal(); saveState();
}

function submitPocket(e) {
    e.preventDefault();
    const cat = document.getElementById('p-cat').value;
    if (!supportsPockets(cat)) return alert('Les sous-poches sont réservées au PEA.');
    state.pockets.push({ id: 'p' + Date.now(), category: cat, name: document.getElementById('p-name').value, targetPct: parseFloat(document.getElementById('p-pct').value) });
    closeModal(); saveState();
}

function submitAsset(e) {
    e.preventDefault();
    const cat = document.getElementById('a-cat').value;
    const pocketId = supportsPockets(cat) ? document.getElementById('a-poc').value : '';
    state.assets.push({
        id: 'a' + Date.now(),
        category: cat,
        pocketId,
        name: document.getElementById('a-name').value,
        type: document.getElementById('a-type').value,
        ticker: document.getElementById('a-tick').value,
        qty: parseFloat(document.getElementById('a-qty').value),
        price: parseFloat(document.getElementById('a-prc').value),
        invested: parseFloat(document.getElementById('a-inv').value)
    });
    closeModal(); saveState();
}

function submitDCA(e) {
    e.preventDefault();
    const a = state.assets.find(x => x.id === document.getElementById('d-ast').value);
    const qty = parseFloat(document.getElementById('d-qty').value);
    const raw = document.getElementById('d-amt').value;
    const fee = parseFloat(document.getElementById('d-fee').value) || 0;
    const amt = raw !== '' ? parseFloat(raw) : (qty * a.price);

    state.dcaHistory.push({ id: 'd' + Date.now(), assetId: a.id, date: document.getElementById('d-date').value, qty, amount: amt, fees: fee });
    a.qty += qty; a.invested += (amt + fee);
    closeModal(); saveState();
}

function submitLoan(e) {
    e.preventDefault();
    state.loans.push({ id: 'l' + Date.now(), name: document.getElementById('l-name').value, amount: parseFloat(document.getElementById('l-amt').value), rate: parseFloat(document.getElementById('l-rate').value), monthly: parseFloat(document.getElementById('l-mon').value), day: parseInt(document.getElementById('l-day').value), startDate: document.getElementById('l-start').value });
    closeModal(); saveState();
}

function runRebalance() {
    const inv = parseFloat(document.getElementById('reb-amt').value);
    if (!inv || inv <= 0) return;
    const curTot = state.assets.reduce((s, a) => s + (a.qty * a.price), 0);
    const futTot = curTot + inv;

    let defs = [], totDef = 0;
    CATEGORIES.forEach(c => {
        const cur = state.assets.filter(a => a.category === c).reduce((s, a) => s + (a.qty * a.price), 0);
        const def = (futTot * ((state.globalTargets[c] || 0) / 100)) - cur;
        if (def > 0) { defs.push({ c, def, cur }); totDef += def; }
    });

    let recs = [];
    defs.forEach(d => {
        const allocCat = inv * (d.def / totDef);
        const futCat = d.cur + allocCat;
        const pocs = supportsPockets(d.c) ? state.pockets.filter(p => p.category === d.c) : [];

        if (pocs.length > 0) {
            let pDefs = [], totPDef = 0;
            pocs.forEach(p => {
                const curP = state.assets.filter(a => a.pocketId === p.id).reduce((s, a) => s + (a.qty * a.price), 0);
                const defP = (futCat * (p.targetPct / 100)) - curP;
                if (defP > 0) { pDefs.push({ p, defP }); totPDef += defP; }
            });
            if (totPDef > 0) {
                pDefs.forEach(pd => {
                    const names = state.assets.filter(a => a.pocketId === pd.p.id).map(a => a.name).join(', ');
                    recs.push({ cat: d.c, label: pd.p.name, amt: allocCat * (pd.defP / totPDef), names });
                });
                return;
            }
        }

        const names = state.assets.filter(a => a.category === d.c).map(a => a.name).join(', ');
        recs.push({ cat: d.c, label: 'Actifs directs', amt: allocCat, names });
    });

    document.getElementById('reb-res').innerHTML = recs.filter(r => r.amt >= 1).map(r => `
        <div class="bg-slate-900 border border-slate-700 p-3 rounded-lg flex justify-between items-center">
            <div><span class="text-xs text-blue-400 font-bold">${r.cat}</span> → <span class="text-sm font-semibold">${r.label}</span><p class="text-[11px] text-slate-400">Actifs : ${r.names || 'Aucun'}</p></div>
            <span class="font-bold text-emerald-400">${formatEUR(r.amt)}</span>
        </div>`).join('') || `<p class="text-xs text-emerald-400">Votre patrimoine est déjà équilibré !</p>`;
}

function exportData() {
    const a = document.createElement('a');
    a.href = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(state, null, 2));
    a.download = `patrimoine_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
}

function importData(e) {
    const file = e.target.files[0];
    if (!file) return;
    const r = new FileReader();
    r.onload = ev => { try { state = JSON.parse(ev.target.result); saveState(); alert('Import réussi !'); } catch (err) { alert('Fichier invalide'); } };
    r.readAsText(file);
}

initUI();
loadState();
renderAll();
