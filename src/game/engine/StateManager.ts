import { produce, enableES5 } from 'immer';
import { GameState, GameConfig, DEFAULT_GAME_CONFIG, GameEvents, EmployeeComputedStats, StoreMetrics, ProfitabilityStatus, MonthlyExpenses, AnnualCharges, SpecializationInfo } from '../types';
import { EventBus } from './EventBus';
import { departments, upgrades, employees, products, rarities, upgradeCategories } from '../config';
import { openDB } from 'idb';

enableES5();

const SAVE_KEY = 'supermarket_u_tycoon_v2';
const SAVE_VERSION = 2;
const AUTO_SAVE_INTERVAL = 5000; // 5 secondes

export class StateManager {
  private state: GameState;
  private eventBus: EventBus;
  private db: IDBDatabase | null = null;
  private autoSaveTimer: number | null = null;
  private listeners: Map<keyof GameEvents, Set<Function>> = new Map();

  constructor(eventBus: EventBus) {
    this.eventBus = eventBus;
    this.state = this.createDefaultState();
    this.initDB();
  }

  // --- Initialisation ---

  private createDefaultState(): GameState {
    const upgradesState: Record<string, number> = {};
    upgrades.forEach(u => { upgradesState[u.id] = 1; });

    const employeesState: Record<string, EmployeeState> = {};
    employees.forEach(e => {
      employeesState[e.id] = {
        owned: e.starterOwned,
        level: 1,
        stars: 0,
        fragments: e.starterOwned ? 2 : 0,
        assignedDept: e.starterOwned ? e.specialty : null,
        equipLevels: [1, 1, 1, 1],
        totalXp: 0
      };
    });

    const productsState: Record<string, ProductState> = {};
    products.forEach(p => {
      if (p.starter) {
        productsState[p.id] = { implanted: true, dailySales: 0, weeklySales: 0, totalSales: 0 };
      }
    });

    const stocksState: Record<string, number> = {};
    departments.filter(d => d.type !== DepartmentType.GLOBAL && d.type !== DepartmentType.SERVICE).forEach(d => {
      stocksState[d.id] = 240;
    });

    return {
      version: SAVE_VERSION,
      lastSaved: Date.now(),
      playtime: 0,
      money: 6000,
      xp: 0,
      storeLevel: 1,
      day: 1,
      month: 1,
      year: 1,
      timeMin: DEFAULT_GAME_CONFIG.dayStartMin,
      speedMult: 1,
      paused: false,
      reserveStock: 1800,
      maxReserveCapacity: DEFAULT_GAME_CONFIG.baseReserveCapacity,
      upgrades: upgradesState,
      employees: employeesState,
      products: productsState,
      stocks: stocksState,
      manuQueue: [],
      pendingDeliveries: [],
      driveOrders: [],
      dailyStats: this.createEmptyPeriodStats(),
      monthlyStats: this.createEmptyPeriodStats(),
      annualStats: this.createEmptyAnnualStats(),
      monthHistory: [],
      annualHistory: [],
      ui: {
        overlayLighting: false,
        overlayThermal: false,
        activeTab: null,
        activeUpgradeCat: UpgradeCategory.RENOVATIONS,
        activeProdDept: 'all',
        activeProdStatus: 'all',
        prodSearchQuery: '',
        cameraTarget: 'magasin',
        zoomLevel: 1
      }
    };
  }

  private createEmptyPeriodStats(): PeriodStats {
    return {
      revenue: 0, cogs: 0, grossMargin: 0, cashIn: 0,
      itemsSold: 0, checkouts: 0, driveDeliveries: 0,
      wasteLoss: 0, suppliersPaidAuto: 0, suppliersPaidEarly: 0,
      byDept: {}
    };
  }

  private createEmptyAnnualStats(): AnnualStats {
    return {
      revenue: 0, fournisseurs: 0, electricite: 0, gaz: 0,
      eauEntretien: 0, salaires: 0, loyerAssurance: 0,
      netBeforeAnnualTax: 0, itemsSold: 0, checkouts: 0,
      driveDeliveries: 0, monthsCompleted: 0
    };
  }

  private async initDB(): Promise<void> {
    try {
      this.db = await openDB('supermarket-u-tycoon', 1, {
        upgrade(db) {
          db.createObjectStore('saves');
          db.createObjectStore('screenshots');
        }
      });
    } catch (e) {
      console.warn('IndexedDB non disponible, fallback localStorage');
    }
  }

  // --- Accès à l'état (lecture seule) ---

  getState(): Readonly<GameState> {
    return this.state;
  }

  getStateRef(): GameState {
    return this.state;
  }

  // --- Mutations via Immer (produce) ---

  private mutate(recipe: (draft: GameState) => void): void {
    this.state = produce(this.state, recipe);
    this.eventBus.emit('state-changed', this.state);
  }

  // --- Persistance ---

  async load(): Promise<GameState> {
    try {
      // Essaie IndexedDB d'abord
      if (this.db) {
        const saved = await this.db.get('saves', 'main');
        if (saved) {
          this.state = this.migrateSave(saved);
          this.startAutoSave();
          return this.state;
        }
      }

      // Fallback localStorage
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.state = this.migrateSave(parsed);
      }
    } catch (e) {
      console.error('Erreur chargement save:', e);
      this.state = this.createDefaultState();
    }
    this.startAutoSave();
    return this.state;
  }

  private migrateSave(saved: any): GameState {
    if (!saved.version || saved.version < SAVE_VERSION) {
      console.log(`Migration save v${saved.version || 1} -> v${SAVE_VERSION}`);
      // Appliquer les migrations ici
      const defaultState = this.createDefaultState();
      return produce(defaultState, (draft) => {
        Object.assign(draft, saved);
        draft.version = SAVE_VERSION;
        // Assurer que tous les champs existent
        if (!draft.ui) draft.ui = defaultState.ui;
        if (!draft.annualStats) draft.annualStats = defaultState.annualStats;
        // etc.
      });
    }
    return saved;
  }

  async save(): Promise<void> {
    const saveData = {
      ...this.state,
      lastSaved: Date.now()
    };

    try {
      if (this.db) {
        await this.db.put('saves', saveData, 'main');
      } else {
        localStorage.setItem(SAVE_KEY, JSON.stringify(saveData));
      }
      this.eventBus.emit('save-completed');
    } catch (e) {
      console.error('Erreur sauvegarde:', e);
      this.eventBus.emit('save-failed', e as Error);
    }
  }

  private startAutoSave(): void {
    if (this.autoSaveTimer) clearInterval(this.autoSaveTimer);
    this.autoSaveTimer = window.setInterval(() => this.save(), AUTO_SAVE_INTERVAL);
  }

  async exportSave(): Promise<string> {
    return JSON.stringify(this.state, null, 2);
  }

  async importSave(json: string): Promise<void> {
    const parsed = JSON.parse(json);
    this.state = this.migrateSave(parsed);
    await this.save();
    this.eventBus.emit('state-changed', this.state);
  }

  async reset(): Promise<void> {
    this.state = this.createDefaultState();
    await this.save();
    this.eventBus.emit('state-changed', this.state);
  }

  // --- Calculs Dérivés (Mémoïsables) ---

  getStoreMetrics(): StoreMetrics {
    const s = this.state;
    const metrics: StoreMetrics = {
      customerFlow: DEFAULT_GAME_CONFIG.baseCustomerFlow,
      attractiveness: DEFAULT_GAME_CONFIG.baseAttractiveness,
      satisfaction: DEFAULT_GAME_CONFIG.baseSatisfaction,
      morale: DEFAULT_GAME_CONFIG.baseMorale,
      basketSize: 1.05,
      checkoutSpeed: DEFAULT_GAME_CONFIG.baseCheckoutSpeed,
      checkoutCap: DEFAULT_GAME_CONFIG.baseCheckoutCap,
      driveSpeed: DEFAULT_GAME_CONFIG.baseDriveSpeed,
      driveCap: DEFAULT_GAME_CONFIG.baseDriveCap,
      driveValue: 1.05,
      globalRestock: 1.1,
      globalSalesMult: 1.0,
      globalMarginBonus: 0,
      deptBonuses: {}
    };

    // Initialiser bonus par département
    departments.forEach(d => {
      metrics.deptBonuses[d.id] = {
        salesMult: 1.0,
        marginBonus: 0,
        restockSpeed: metrics.globalRestock,
        wasteRed: 0,
        staffCount: 0
      };
    });

    // Appliquer upgrades
    upgrades.forEach(u => {
      const lvl = (s.upgrades[u.id] || 1) - 1;
      if (lvl <= 0 || !u.effect) return;
      const eff = u.effect;
      
      if (eff.customerFlow) metrics.customerFlow += lvl * eff.customerFlow;
      if (eff.attractiveness) metrics.attractiveness += lvl * eff.attractiveness;
      if (eff.satisfaction) metrics.satisfaction += lvl * eff.satisfaction;
      if (eff.morale) metrics.morale += lvl * eff.morale;
      if (eff.basketSize) metrics.basketSize += lvl * eff.basketSize;
      if (eff.checkoutSpeed) metrics.checkoutSpeed += lvl * eff.checkoutSpeed;
      if (eff.checkoutCap) metrics.checkoutCap += lvl * eff.checkoutCap;
      if (eff.driveSpeed) metrics.driveSpeed += lvl * eff.driveSpeed;
      if (eff.driveCap) metrics.driveCap += lvl * eff.driveCap;
      if (eff.driveValue) metrics.driveValue += lvl * eff.driveValue;
      if (eff.globalSalesMult) metrics.globalSalesMult += lvl * eff.globalSalesMult;
      if (eff.globalMarginBonus) metrics.globalMarginBonus += lvl * eff.globalMarginBonus;
      if (u.dept === 'direction' && eff.restockSpeed) metrics.globalRestock += lvl * eff.restockSpeed;
    });

    // Appliquer upgrades par département
    upgrades.forEach(u => {
      const lvl = (s.upgrades[u.id] || 1) - 1;
      if (lvl <= 0 || !u.effect || !metrics.deptBonuses[u.dept]) return;
      const db = metrics.deptBonuses[u.dept];
      const eff = u.effect;
      if (eff.salesMult) db.salesMult += lvl * eff.salesMult;
      if (eff.marginBonus) db.marginBonus += lvl * eff.marginBonus;
      if (eff.restockSpeed && u.dept !== 'direction') db.restockSpeed += lvl * eff.restockSpeed;
      if (eff.wasteRed) db.wasteRed += lvl * eff.wasteRed;
    });

    // Appliquer employés
    employees.forEach(empDef => {
      const es = s.employees[empDef.id];
      if (!es || !es.owned || !es.assignedDept) return;
      const stats = this.getEmployeeComputedStats(empDef, es);
      const d = es.assignedDept;
      if (metrics.deptBonuses[d]) metrics.deptBonuses[d].staffCount++;
      
      metrics.satisfaction += stats.satisfaction * 0.25;
      metrics.morale += stats.moral * 0.05;

      if (d === 'direction') {
        metrics.globalSalesMult += stats.salesBonus + (stats.skillBonusPct / 400);
        metrics.globalMarginBonus += stats.marginBonus;
      } else if (d === 'caisses') {
        metrics.checkoutSpeed += (stats.vitesse / 110) + stats.salesBonus;
      } else if (d === 'drive') {
        metrics.driveSpeed += (stats.vitesse / 100) + stats.salesBonus;
        metrics.driveValue += stats.marginBonus;
      } else if (d === 'reserve') {
        metrics.globalRestock += (stats.vitesse / 120);
      } else if (metrics.deptBonuses[d]) {
        const db = metrics.deptBonuses[d];
        db.salesMult += stats.salesBonus + (stats.skillBonusPct / 450);
        db.marginBonus += stats.marginBonus;
        db.restockSpeed += (stats.vitesse / 95);
        db.wasteRed += Math.min(0.45, stats.qualite / 300);
      }
    });

    // Morale multiplier
    const moraleMult = 0.88 + Math.min(0.35, (metrics.morale - 50) / 230);
    metrics.customerFlow *= moraleMult;
    metrics.checkoutSpeed *= moraleMult;
    metrics.driveSpeed *= moraleMult;
    metrics.globalRestock *= moraleMult;

    metrics.satisfaction = Math.min(100, Math.round(metrics.satisfaction));
    metrics.morale = Math.min(100, Math.round(metrics.morale));
    metrics.attractiveness = Math.min(999, Math.round(metrics.attractiveness));

    return metrics;
  }

  getEmployeeComputedStats(empDef: EmployeeConfig, empState: EmployeeState): EmployeeComputedStats {
    const lvlScale = 1 + (empState.level - 1) * 0.04;
    const eq = empState.equipLevels;
    const stars = empState.stars;
    const spec = this.getSpecializationInfo(empDef, empState);
    const skillTierIdx = Math.min(empDef.skill.tiers.length - 1, stars);
    const skillBonusPct = empDef.skill.tiers[skillTierIdx];

    return {
      vitesse: Math.round((empDef.stats.vitesse * lvlScale + stars * empDef.statGrowth.vitesse + (eq[0] - 1) * 5) * (spec.mult || 1)),
      qualite: Math.round((empDef.stats.qualite * lvlScale + stars * empDef.statGrowth.qualite + (eq[1] - 1) * 5) * (spec.mult || 1)),
      endurance: Math.round((empDef.stats.endurance * lvlScale + stars * empDef.statGrowth.endurance + (eq[2] - 1) * 20) * (spec.mult || 1)),
      efficacite: Math.round((empDef.stats.efficacite * lvlScale + stars * empDef.statGrowth.efficacite) * (spec.mult || 1)),
      satisfaction: Math.round((empDef.stats.satisfaction * lvlScale + stars * empDef.statGrowth.satisfaction + (eq[3] - 1) * 3) * (spec.mult || 1)),
      moral: Math.round((empDef.stats.moral * lvlScale + stars * empDef.statGrowth.moral)),
      salesBonus: ((empDef.bonusSales + stars * empDef.bonusSalesGrowth) * (spec.mult || 0)),
      marginBonus: ((empDef.bonusMargin + stars * empDef.bonusMarginGrowth) * (spec.mult || 0)),
      skillBonusPct,
      spec
    };
  }

  getSpecializationInfo(empDef: EmployeeConfig, empState: EmployeeState): SpecializationInfo {
    if (!empState.assignedDept) {
      return { mult: 0, status: 'unassigned', label: 'Non affecté', badgeClass: 'badge-muted' };
    }
    if (empDef.specialty === 'direction' && empState.assignedDept === 'direction') {
      return { mult: 1.25, status: 'specialty', label: 'Spécialiste (+25%)', badgeClass: 'badge-green' };
    }
    if (empState.assignedDept === empDef.specialty) {
      return { mult: 1.25, status: 'specialty', label: 'Spécialité (+25%)', badgeClass: 'badge-green' };
    }
    const specDept = departments.find(d => d.id === empDef.specialty);
    const polyvalenceMitigation = Math.min(0.20, (empState.level - 1) * 0.002 + empState.stars * 0.02);
    if (specDept && specDept.related && specDept.related.includes(empState.assignedDept)) {
      const m = Math.min(1.0, 0.85 + polyvalenceMitigation);
      const pct = Math.round((m - 1) * 100);
      return { mult: m, status: 'related', label: `Poste proche (${pct}%)`, badgeClass: 'badge-amber' };
    }
    const m = Math.min(0.95, 0.65 + polyvalenceMitigation);
    const pct = Math.round((m - 1) * 100);
    return { mult: m, status: 'offpost', label: `Hors poste (${pct}%)`, badgeClass: 'badge-red' };
  }

  getMonthlyExpensesBreakdown(): MonthlyExpenses {
    const s = this.state;
    const u = s.upgrades;

    // 1. Fournisseurs (15% différés)
    const fournisseursTotal = Math.round(s.monthlyStats.cogs || 0);
    const fournisseursAuto = Math.round(s.monthlyStats.suppliersPaidAuto || 0);
    const fournisseursEarly = Math.round(s.monthlyStats.suppliersPaidEarly || 0);
    const fournisseurs = Math.max(0, fournisseursTotal - fournisseursAuto - fournisseursEarly);

    // 2. Électricité
    const ledDiscount = 1 - Math.min(0.35, ((u.ren_eclairage_global || 1) - 1) * 0.08);
    const elecRaw = 140
      + ((u.frais_frigo || 1) - 1) * 18
      + ((u.frais_congelateur || 1) - 1) * 20
      + ((u.gen_clim || 1) - 1) * 15
      + ((u.ext_enseigne || 1) - 1) * 14
      + ((u.drv_equipement || 1) - 1) * 10
      + s.storeLevel * 8;
    const electricite = Math.round(elecRaw * ledDiscount);

    // 3. Gaz
    const gasDiscount = 1 - Math.min(0.35, ((u.gen_murs || 1) - 1) * 0.04 + ((u.gen_porte || 1) - 1) * 0.03);
    const gazRaw = 85
      + ((u.gen_chauffage || 1) - 1) * 18
      + ((u.trad_boulangerie_equipement || 1) - 1) * 14
      + s.storeLevel * 5;
    const gaz = Math.round(gazRaw * gasDiscount);

    // 4. Eau/Entretien
    const eauEntretien = Math.round(65
      + ((u.ext_parking_clients || 1) - 1) * 8
      + ((u.trad_poissonnerie_vitrine || 1) - 1) * 10
      + ((u.emp_toilettes || 1) - 1) * 6
      + s.storeLevel * 4);

    // 5. Salaires
    let salaires = 0;
    employees.forEach(empDef => {
      const es = s.employees[empDef.id];
      if (es && es.owned) salaires += this.getEmployeeMonthlySalary(empDef, es);
    });

    // 6. Loyer/Assurance
    const loyerAssurance = Math.round(220
      + ((u.res_agrandissement || 1) - 1) * 26
      + ((u.drv_surface || 1) - 1) * 20
      + s.storeLevel * 12);

    const totalFixes = electricite + gaz + eauEntretien + salaires + loyerAssurance;
    const totalCharges = fournisseurs + totalFixes;

    return {
      fournisseurs, fournisseursTotal, fournisseursAuto, fournisseursEarly,
      electricite, gaz, eauEntretien, salaires, loyerAssurance,
      totalFixes, totalCharges
    };
  }

  getProfitabilityStatus(): ProfitabilityStatus {
    const exp = this.getMonthlyExpensesBreakdown();
    const cashInMonth = Math.round(this.state.monthlyStats.cashIn || 0);
    const revMonth = Math.round(this.state.monthlyStats.revenue || 0);
    const grossMarginMonth = Math.round(this.state.monthlyStats.grossMargin || 0);
    const netMonth = Math.round(grossMarginMonth - exp.totalFixes);
    const marginRate = revMonth > 0 ? Math.round((netMonth / revMonth) * 100) : 0;
    const isProfitable = netMonth >= 0;
    const provisionNeeded = exp.totalCharges;
    const cashSafe = this.state.money >= provisionNeeded;

    return { isProfitable, cashSafe, netMonth, marginRate, provisionNeeded, cashInMonth, grossMarginMonth };
  }

  getAnnualChargesBreakdown(): AnnualCharges {
    const s = this.state;
    const prof = this.getProfitabilityStatus();
    const a = s.annualStats;
    const projectedNetBeforeTax = Math.round((a.netBeforeAnnualTax || 0) + (a.monthsCompleted < 12 ? prof.netMonth : 0));

    const impotSocietes = projectedNetBeforeTax > 0 ? Math.round(projectedNetBeforeTax * 0.10) : 0;

    const rawCfe = Math.round(650 + s.storeLevel * 95 + ((s.upgrades.res_agrandissement || 1) - 1) * 110);
    const rawCotis = Math.round(450 + this.getOwnedEmployeeCount() * 75 + s.storeLevel * 50);

    const maxNonIs = projectedNetBeforeTax > 0 ? Math.round(projectedNetBeforeTax * 0.15) : 350;
    const rawNonIs = rawCfe + rawCotis;
    const scale = rawNonIs > maxNonIs && rawNonIs > 0 ? (maxNonIs / rawNonIs) : 1;
    const cfeTascom = Math.round(rawCfe * scale);
    const cotisationsEntreprise = Math.round(rawCotis * scale);

    const totalAnnuel = impotSocietes + cfeTascom + cotisationsEntreprise;

    return {
      year: s.year,
      monthsCompleted: a.monthsCompleted,
      annualRevenue: Math.round((a.revenue || 0) + (a.monthsCompleted < 12 ? (s.monthlyStats.revenue || 0) : 0)),
      projectedNetBeforeTax,
      impotSocietes,
      cfeTascom,
      cotisationsEntreprise,
      totalAnnuel,
      netAfterAnnualTax: projectedNetBeforeTax - totalAnnuel
    };
  }

  getEmployeeMonthlySalary(empDef: EmployeeConfig, empState: EmployeeState): number {
    const baseByRarity: Record<EmployeeRarity, number> = {
      [EmployeeRarity.COMMON]: 110,
      [EmployeeRarity.RARE]: 155,
      [EmployeeRarity.EPIC]: 220,
      [EmployeeRarity.LEGENDARY]: 310
    };
    const base = baseByRarity[empDef.rarity] || 140;
    return Math.round(base + (empState.level - 1) * 4 + empState.stars * 25);
  }

  getOwnedEmployeeCount(): number {
    return Object.values(this.state.employees).filter(e => e.owned).length;
  }

  getTeamTotalPower(): number {
    let sum = 0;
    employees.forEach(e => {
      const es = this.state.employees[e.id];
      if (es && es.owned) sum += this.getEmployeePower(e, es);
    });
    return sum;
  }

  getEmployeePower(empDef: EmployeeConfig, empState: EmployeeState): number {
    const equipSum = empState.equipLevels.reduce((a, b) => a + b, 0) - 4;
    return Math.round(empDef.basePower + (empState.level - 1) * (empDef.basePower * 0.045) + empState.stars * empDef.powerPerStar + equipSum * 38);
  }

  getXPForNextLevel(lvl: number): number {
    return Math.round(DEFAULT_GAME_CONFIG.xpCurveBase + (lvl - 1) * DEFAULT_GAME_CONFIG.xpCurveLinear + Math.pow(lvl, 1.55) * DEFAULT_GAME_CONFIG.xpCurveExp);
  }

  addXP(amount: number): boolean {
    if (this.state.storeLevel >= DEFAULT_GAME_CONFIG.maxStoreLevel) return false;
    this.mutate(draft => {
      draft.xp += amount;
      while (draft.storeLevel < DEFAULT_GAME_CONFIG.maxStoreLevel && draft.xp >= this.getXPForNextLevel(draft.storeLevel)) {
        draft.xp -= this.getXPForNextLevel(draft.storeLevel);
        draft.storeLevel++;
      }
    });
    return true; // simplified
  }

  getUpgradeCost(upgDef: UpgradeConfig, currentLvl: number): number {
    const mult = upgDef.costMult || 1.42;
    return Math.round(upgDef.baseCost * Math.pow(mult, currentLvl - 1));
  }

  getManuDuration(upgDef: UpgradeConfig, targetLvl: number): number {
    const ordBonus = 1 - Math.min(0.35, ((this.state.upgrades.emp_ordinateur || 1) - 1) * 0.04);
    const raw = upgDef.baseTime * (1 + (targetLvl - 2) * 0.52);
    return Math.max(8, Math.round(raw * ordBonus));
  }

  getReserveCapacity(): number {
    let cap = DEFAULT_GAME_CONFIG.baseReserveCapacity;
    upgrades.forEach(u => {
      if (u.effect?.reserveCap) {
        cap += ((this.state.upgrades[u.id] || 1) - 1) * u.effect.reserveCap;
      }
    });
    return cap;
  }

  getDeptStockCapacity(deptId: string): number {
    let cap = DEFAULT_GAME_CONFIG.baseDeptStockCapacity;
    cap += ((this.state.upgrades.ren_rayonnage_global || 1) - 1) * 350;
    upgrades.forEach(u => {
      if (u.dept === deptId && u.effect?.stockCap) {
        cap += ((this.state.upgrades[u.id] || 1) - 1) * u.effect.stockCap;
      }
    });
    return cap;
  }

  isProductImplanted(prodId: string): boolean {
    return !!this.state.products[prodId]?.implanted;
  }

  getImplantedCount(): number {
    return Object.values(this.state.products).filter(p => p.implanted).length;
  }
}
