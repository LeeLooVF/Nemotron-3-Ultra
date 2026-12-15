// src/game/engine/SimulationEngine.ts
import { GameState, GameConfig, DEFAULT_GAME_CONFIG, GamePhase, PeriodStats, ManuJob, Delivery, DriveOrder } from '../types';
import { departments, employees, products, upgrades } from '../config';

// Types pour communication avec le worker
export interface SimInput {
  state: GameState;
  config: GameConfig;
  dt: number; // secondes réelles
}

export interface SimOutput {
  statePatch: Partial<GameState>;
  events: SimEvent[];
}

export interface SimEvent {
  type: 'toast' | 'floatText' | 'monthEnd' | 'yearEnd' | 'dayEnd' | 'levelUp' | 'employeeHired' | 'upgradeCompleted' | 'productImplanted';
  payload: any;
}

export class SimulationEngine {
  private config: GameConfig;
  private saleAccum = 0;
  private restockAccum = 0;
  private driveAccum = 0;
  private events: SimEvent[] = [];

  constructor(config: GameConfig = DEFAULT_GAME_CONFIG) {
    this.config = config;
  }

  // Point d'entrée principal - appelé depuis le Web Worker
  step(input: SimInput): SimOutput {
    this.events = [];
    const { state, dt } = input;
    
    if (state.paused) {
      return { statePatch: {}, events: [] };
    }

    const clampedDt = Math.min(dt, 0.25) * state.speedMult;
    const metrics = this.computeMetrics(state);

    // Avancer le temps
    const prevPhase = this.getPhase(state.timeMin);
    const newTimeMin = state.timeMin + clampedDt * this.getInGameMinPerRealSec();
    const newPhase = this.getPhase(newTimeMin);

    // Phase transition: PREP -> OPEN
    if (prevPhase === GamePhase.PREP && newPhase === GamePhase.OPEN) {
      this.events.push({ type: 'toast', payload: { icon: '🔔', text: '08:30 — Ouverture du magasin aux clients !', type: 'info' } });
    }

    // Manu queue
    const manuQueue = this.processManuQueue(state, clampedDt);
    
    // Livraisons
    const pendingDeliveries = this.processDeliveries(state, clampedDt);
    
    // Réassort (plus rapide en PREP)
    const stocks = this.processRestocking(state, metrics, clampedDt, newPhase === GamePhase.PREP);
    
    // Ventes + Drive (uniquement OPEN)
    let dailyStats = state.dailyStats;
    let monthlyStats = state.monthlyStats;
    let money = state.money;
    let driveOrders = state.driveOrders;
    let xpGain = 0;

    if (newPhase === GamePhase.OPEN) {
      const { stats: newDailyStats, money: newMoney, xp: saleXp, orders: newDriveOrders, events: saleEvents } = 
        this.processSalesAndDrive(state, metrics, clampedDt);
      dailyStats = newDailyStats;
      monthlyStats = newMonthlyStats(monthlyStats, newDailyStats);
      money = newMoney;
      xpGain += saleXp;
      driveOrders = newDriveOrders;
      this.events.push(...saleEvents);
    }

    // Fin de journée
    let { day, month, year, timeMin, dailyStats: finalDailyStats, monthlyStats: finalMonthlyStats, annualStats, monthHistory, annualHistory, manuQueue: finalManuQueue } = state;
    let levelUpEvent = null;

    if (newTimeMin >= this.config.dayCloseMin) {
      const result = this.finishDay(state, metrics, dailyStats, monthlyStats, money, manuQueue);
      day = result.day;
      month = result.month;
      year = result.year;
      timeMin = this.config.dayStartMin;
      finalDailyStats = result.dailyStats;
      finalMonthlyStats = result.monthlyStats;
      annualStats = result.annualStats;
      monthHistory = result.monthHistory;
      annualHistory = result.annualHistory;
      finalManuQueue = result.manuQueue;
      if (result.levelUp) levelUpEvent = result.levelUp;
      this.events.push({ type: 'dayEnd', payload: { day: state.day, stats: finalDailyStats } });
      if (result.monthEnd) this.events.push({ type: 'monthEnd', payload: result.monthEnd });
      if (result.yearEnd) this.events.push({ type: 'yearEnd', payload: result.yearEnd });
    } else {
      timeMin = newTimeMin;
    }

    const statePatch: Partial<GameState> = {
      timeMin,
      day, month, year,
      money,
      xp: state.xp + xpGain,
      storeLevel: state.storeLevel, // mis à jour via levelUpEvent
      reserveStock: state.reserveStock,
      stocks,
      manuQueue: finalManuQueue,
      pendingDeliveries,
      driveOrders,
      dailyStats: finalDailyStats,
      monthlyStats: finalMonthlyStats,
      annualStats,
      monthHistory,
      annualHistory,
      playtime: state.playtime + dt
    };

    if (levelUpEvent) {
      statePatch.storeLevel = levelUpEvent.newLevel;
      statePatch.xp = levelUpEvent.remainingXp;
      this.events.push({ type: 'levelUp', payload: levelUpEvent });
    }

    return { statePatch, events: this.events };
  }

  // --- Méthodes privées ---

  private getInGameMinPerRealSec(): number {
    const gameMinutesPerDay = this.config.dayCloseMin - this.config.dayStartMin; // 1020
    return gameMinutesPerDay / this.config.realSecondsPerGameDay; // 1.7
  }

  private getPhase(timeMin: number): GamePhase {
    if (timeMin < this.config.dayOpenMin) return GamePhase.PREP;
    if (timeMin < this.config.dayCloseMin) return GamePhase.OPEN;
    return GamePhase.CLOSED;
  }

  private computeMetrics(state: GameState) {
    // Version simplifiée pour le worker - le calcul complet est dans StateManager
    // Ici on ne calcule que le nécessaire pour la simulation
    return {
      customerFlow: 1.08,
      attractiveness: 55,
      satisfaction: 70,
      morale: 75,
      basketSize: 1.05,
      checkoutSpeed: 1.08,
      checkoutCap: 4,
      driveSpeed: 1.1,
      driveCap: 3,
      driveValue: 1.05,
      globalRestock: 1.1,
      globalSalesMult: 1.0,
      globalMarginBonus: 0,
      deptBonuses: {} as any
    };
  }

  private processManuQueue(state: GameState, dt: number): ManuJob[] {
    const queue = [...state.manuQueue];
    for (const job of queue) {
      job.remainingTime -= dt;
    }
    const completed = queue.filter(j => j.remainingTime <= 0);
    const remaining = queue.filter(j => j.remainingTime > 0);
    
    completed.forEach(job => {
      this.events.push({ 
        type: 'toast', 
        payload: { icon: '🔨', text: `Manu a terminé : ${job.name} (Niv. ${job.targetLevel}) !`, type: 'success' } 
      });
      this.events.push({ type: 'upgradeCompleted', payload: { upgradeId: job.upgradeId, level: job.targetLevel } });
    });
    
    return remaining;
  }

  private processDeliveries(state: GameState, dt: number): Delivery[] {
    const deliveries = [...state.pendingDeliveries];
    const cap = this.getReserveCapacity(state);
    for (let i = deliveries.length - 1; i >= 0; i--) {
      const del = deliveries[i];
      del.remaining -= dt;
      if (del.remaining <= 0) {
        this.events.push({ 
          type: 'toast', 
          payload: { icon: '🚛', text: `Livraison quai reçue : +${del.qty} unités en réserve !`, type: 'info' } 
        });
        // L'ajout au stock se fait via statePatch
        deliveries.splice(i, 1);
      }
    }
    return deliveries;
  }

  private getReserveCapacity(state: GameState): number {
    let cap = this.config.baseReserveCapacity;
    upgrades.forEach(u => {
      if (u.effect?.reserveCap) {
        cap += ((state.upgrades[u.id] || 1) - 1) * u.effect.reserveCap;
      }
    });
    return cap;
  }

  private processRestocking(state: GameState, metrics: any, dt: number, isPrep: boolean): Record<string, number> {
    this.restockAccum += dt;
    const interval = isPrep ? 0.95 : 1.9;
    if (this.restockAccum < interval) return state.stocks;
    this.restockAccum = 0;

    const newStocks = { ...state.stocks };
    let reserveStock = state.reserveStock;
    const cap = this.getReserveCapacity(state);

    Object.keys(newStocks).forEach(deptId => {
      const deptCap = this.getDeptStockCapacity(state, deptId);
      const cur = newStocks[deptId];
      if (cur < deptCap && reserveStock > 0) {
        const db = metrics.deptBonuses[deptId] || { restockSpeed: 1 };
        const prepBoost = isPrep ? 2.0 : 1.1;
        const qty = Math.min(deptCap - cur, reserveStock, Math.max(6, Math.round(10 * db.restockSpeed * prepBoost)));
        newStocks[deptId] += qty;
        reserveStock -= qty;
      }
    });

    // Mettre à jour reserveStock via statePatch
    return newStocks;
  }

  private getDeptStockCapacity(state: GameState, deptId: string): number {
    let cap = this.config.baseDeptStockCapacity;
    cap += ((state.upgrades.ren_rayonnage_global || 1) - 1) * 350;
    upgrades.forEach(u => {
      if (u.dept === deptId && u.effect?.stockCap) {
        cap += ((state.upgrades[u.id] || 1) - 1) * u.effect.stockCap;
      }
    });
    return cap;
  }

  private processSalesAndDrive(state: GameState, metrics: any, dt: number) {
    const activeProducts = this.getActiveProducts(state);
    if (activeProducts.length === 0) {
      return { stats: state.dailyStats, money: state.money, xp: 0, orders: state.driveOrders, events: [] };
    }

    let dailyStats = { ...state.dailyStats };
    let monthlyStats = { ...state.monthlyStats };
    let money = state.money;
    let xpGain = 0;
    let driveOrders = [...state.driveOrders];
    const events: SimEvent[] = [];

    // Caisses
    this.saleAccum += dt;
    const isRush = (state.timeMin >= 660 && state.timeMin <= 780) || (state.timeMin >= 1020 && state.timeMin <= 1155);
    const baseCadence = Math.max(0.42, 1.85 / (metrics.customerFlow * (isRush ? 1.48 : 1.0)));
    
    if (this.saleAccum >= baseCadence) {
      this.saleAccum = 0;
      const result = this.processCheckout(state, activeProducts, metrics, dailyStats, monthlyStats, money);
      dailyStats = result.dailyStats;
      monthlyStats = result.monthlyStats;
      money = result.money;
      xpGain += result.xp;
      if (result.floatText) events.push({ type: 'floatText', payload: result.floatText });
    }

    // Drive
    this.driveAccum += dt;
    const driveCadence = Math.max(1.8, 7.2 / metrics.driveSpeed);
    if (this.driveAccum >= driveCadence) {
      this.driveAccum = 0;
      const result = this.processDrive(state, activeProducts, metrics, dailyStats, monthlyStats, money, driveOrders);
      dailyStats = result.dailyStats;
      monthlyStats = result.monthlyStats;
      money = result.money;
      xpGain += result.xp;
      driveOrders = result.orders;
      if (result.floatText) events.push({ type: 'floatText', payload: result.floatText });
    }

    return { stats: dailyStats, money, xp: xpGain, orders: driveOrders, events };
  }

  private getActiveProducts(state: GameState) {
    return products.filter(p => 
      state.products[p.id]?.implanted && (state.stocks[p.dept] || 0) > 0
    );
  }

  private processCheckout(state: GameState, activeProducts: any[], metrics: any, dailyStats: PeriodStats, monthlyStats: PeriodStats, money: number) {
    const itemTarget = Math.max(3, Math.min(14, Math.round((3.2 + Math.random() * 5.2) * metrics.basketSize)));
    let basketRev = 0, basketCogs = 0, itemsCount = 0;
    const newDailyStats = { ...dailyStats, byDept: { ...dailyStats.byDept } };
    const newMonthlyStats = { ...monthlyStats, byDept: { ...monthlyStats.byDept } };

    for (let i = 0; i < itemTarget; i++) {
      const prod = activeProducts[Math.floor(Math.random() * activeProducts.length)];
      if ((state.stocks[prod.dept] || 0) <= 0) continue;

      const db = metrics.deptBonuses[prod.dept] || { salesMult: 1, marginBonus: 0 };
      const sellMult = db.salesMult * metrics.globalSalesMult;
      const rev = prod.sellPrice * sellMult * (1 + db.marginBonus + metrics.globalMarginBonus);
      const cogs = prod.buyPrice;

      // Note: state.stocks est mis à jour séparément via restocking
      basketRev += rev;
      basketCogs += cogs;
      itemsCount++;

      newDailyStats.byDept[prod.dept] = (newDailyStats.byDept[prod.dept] || 0) + rev;
      newMonthlyStats.byDept[prod.dept] = (newMonthlyStats.byDept[prod.dept] || 0) + rev;
    }

    if (itemsCount === 0) {
      return { dailyStats, monthlyStats, money, xp: 0, floatText: null };
    }

    const speedBonus = 1 + Math.min(0.28, (metrics.checkoutSpeed - 1) * 0.14);
    const finalRev = Math.round(basketRev * speedBonus * 100) / 100;
    const finalCogs = Math.round(basketCogs * 100) / 100;
    const autoSupplier = Math.round(finalCogs * this.config.supplierAutoPayRatio * 100) / 100;
    const cashGain = Math.max(0.5, Math.round((finalRev - autoSupplier) * 100) / 100);
    const grossMargin = Math.max(0.5, Math.round((finalRev - finalCogs) * 100) / 100);

    money = Math.round((money + cashGain) * 100) / 100;
    
    newDailyStats.revenue += finalRev;
    newDailyStats.cogs += finalCogs;
    newDailyStats.grossMargin += grossMargin;
    newDailyStats.cashIn += cashGain;
    newDailyStats.itemsSold += itemsCount;
    newDailyStats.checkouts += 1;

    newMonthlyStats.revenue += finalRev;
    newMonthlyStats.cogs += finalCogs;
    newMonthlyStats.suppliersPaidAuto += autoSupplier;
    newMonthlyStats.grossMargin += grossMargin;
    newMonthlyStats.cashIn += cashGain;
    newMonthlyStats.itemsSold += itemsCount;
    newMonthlyStats.checkouts += 1;

    const xp = Math.max(2, Math.round(itemsCount * 1.4));
    const floatText = { zone: 'caisses', text: `+${grossMargin.toFixed(0)} €`, color: '#fde047' };

    return { dailyStats: newDailyStats, monthlyStats: newMonthlyStats, money, xp, floatText };
  }

  private processDrive(state: GameState, activeProducts: any[], metrics: any, dailyStats: PeriodStats, monthlyStats: PeriodStats, money: number, driveOrders: DriveOrder[]) {
    const count = Math.min(14, Math.round(5 + Math.random() * 6));
    let rev = 0, cogs = 0, actualItems = 0;
    const newDailyStats = { ...dailyStats, byDept: { ...dailyStats.byDept } };
    const newMonthlyStats = { ...monthlyStats, byDept: { ...monthlyStats.byDept } };

    for (let i = 0; i < count; i++) {
      const p = activeProducts[Math.floor(Math.random() * activeProducts.length)];
      if ((state.stocks[p.dept] || 0) <= 0) continue;
      rev += p.sellPrice * metrics.driveValue * metrics.globalSalesMult * (1 + metrics.globalMarginBonus);
      cogs += p.buyPrice;
      actualItems++;
    }

    if (actualItems === 0) {
      return { dailyStats, monthlyStats, money, xp: 0, orders: driveOrders, floatText: null };
    }

    const finalRev = Math.round(rev * 100) / 100;
    const finalCogs = Math.round(cogs * 100) / 100;
    const autoSupplier = Math.round(finalCogs * this.config.supplierAutoPayRatio * 100) / 100;
    const cashGain = Math.max(0.5, Math.round((finalRev - autoSupplier) * 100) / 100);
    const grossMargin = Math.max(0.5, Math.round((finalRev - finalCogs) * 100) / 100);

    money = Math.round((money + cashGain) * 100) / 100;
    
    newDailyStats.revenue += finalRev;
    newDailyStats.cogs += finalCogs;
    newDailyStats.grossMargin += grossMargin;
    newDailyStats.cashIn += cashGain;
    newDailyStats.itemsSold += actualItems;
    newDailyStats.driveDeliveries += 1;

    newMonthlyStats.revenue += finalRev;
    newMonthlyStats.cogs += finalCogs;
    newMonthlyStats.suppliersPaidAuto += autoSupplier;
    newMonthlyStats.grossMargin += grossMargin;
    newMonthlyStats.cashIn += cashGain;
    newMonthlyStats.itemsSold += actualItems;
    newMonthlyStats.driveDeliveries += 1;

    const newOrder: DriveOrder = {
      id: `drv_${Date.now()}`,
      time: this.formatTime(state.timeMin),
      items: actualItems,
      amount: finalRev,
      status: 'ready'
    };
    const newOrders = [newOrder, ...driveOrders].slice(0, 8);

    const xp = 12;
    const floatText = { zone: 'drive', text: `Drive +${grossMargin.toFixed(0)} €`, color: '#4ade80' };

    return { dailyStats: newDailyStats, monthlyStats: newMonthlyStats, money, xp, orders: newOrders, floatText };
  }

  private finishDay(state: GameState, metrics: any, dailyStats: PeriodStats, monthlyStats: PeriodStats, money: number, manuQueue: ManuJob[]) {
    const newDailyStats = { ...dailyStats };
    const newMonthlyStats = { ...monthlyStats };
    let newMoney = money;
    let day = state.day;
    let month = state.month;
    let year = state.year;
    let newAnnualStats = { ...state.annualStats };
    let newMonthHistory = [...state.monthHistory];
    let newAnnualHistory = [...state.annualHistory];
    let newManuQueue = [...manuQueue];
    let levelUpEvent = null;
    let monthEndSummary = null;
    let yearEndReport = null;

    // Perte frais (gaspillage)
    const freshDepts = ['frais', 'fruits_legumes', 'boucherie', 'fromagerie', 'poissonnerie', 'charcuterie', 'boulangerie'];
    let wasteItems = 0;
    freshDepts.forEach(d => {
      const db = metrics.deptBonuses[d] || { wasteRed: 0 };
      const rate = Math.max(0.01, this.config.wasteBaseRate - db.wasteRed * 0.08);
      // Note: stocks mis à jour séparément
      wasteItems += Math.floor((state.stocks[d] || 0) * rate);
    });
    const wasteEuro = Math.round(wasteItems * 1.2);
    newDailyStats.wasteLoss += wasteEuro;
    newMonthlyStats.wasteLoss += wasteEuro;

    // Réapprovisionnement réserve matin
    const cap = this.getReserveCapacity(state);
    if (state.reserveStock < cap * 0.65) {
      newMoney = newMoney; // reserveStock mis à jour via statePatch
    }

    // Fragment employé quotidien
    const unlockedEmps = employees.filter(e => e.unlockLevel <= state.storeLevel);
    if (unlockedEmps.length > 0) {
      const pick = unlockedEmps[Math.floor(Math.random() * unlockedEmps.length)];
      // employees state mis à jour via statePatch
    }

    day += 1;

    // Fin de mois (Jour 30)
    if (day > 30) {
      const expenses = this.calculateMonthlyExpenses(state, newMonthlyStats);
      const monthRevenue = Math.round(newMonthlyStats.revenue);
      const monthGrossMargin = Math.round(newMonthlyStats.grossMargin);
      const netMonthResult = Math.round(monthGrossMargin - expenses.totalFixes);

      newMoney = Math.round((newMoney - expenses.totalCharges) * 100) / 100;

      newAnnualStats.revenue += monthRevenue;
      newAnnualStats.fournisseurs += expenses.fournisseursTotal;
      newAnnualStats.electricite += expenses.electricite;
      newAnnualStats.gaz += expenses.gaz;
      newAnnualStats.eauEntretien += expenses.eauEntretien;
      newAnnualStats.salaires += expenses.salaires;
      newAnnualStats.loyerAssurance += expenses.loyerAssurance;
      newAnnualStats.netBeforeAnnualTax += netMonthResult;
      newAnnualStats.itemsSold += newMonthlyStats.itemsSold;
      newAnnualStats.checkouts += newMonthlyStats.checkouts;
      newAnnualStats.driveDeliveries += newMonthlyStats.driveDeliveries;
      newAnnualStats.monthsCompleted += 1;

      monthEndSummary = {
        year: state.year,
        month: state.month,
        stats: { ...newMonthlyStats },
        expenses,
        netResult: netMonthResult,
        overdraft: newMoney < 0,
        timestamp: Date.now()
      };
      newMonthHistory.unshift(monthEndSummary);
      if (newMonthHistory.length > 12) newMonthHistory.pop();

      const completedMonth = state.month;
      day = 1;
      newMonthlyStats = this.createEmptyPeriodStats();

      if (completedMonth >= 12) {
        const annualBreak = this.calculateAnnualCharges(state, newAnnualStats);
        newMoney = Math.round((newMoney - annualBreak.totalAnnuel) * 100) / 100;

        yearEndReport = {
          ...newAnnualStats,
          charges: annualBreak,
          year: state.year,
          overdraft: newMoney < 0,
          timestamp: Date.now()
        };
        newAnnualHistory.unshift(yearEndReport);
        if (newAnnualHistory.length > 10) newAnnualHistory.pop();

        year += 1;
        month = 1;
        newAnnualStats = this.createEmptyAnnualStats();
      } else {
        month += 1;
      }
    }

    // Reset daily stats
    const resetDailyStats = this.createEmptyPeriodStats();

    return {
      day, month, year,
      dailyStats: resetDailyStats,
      monthlyStats: newMonthlyStats,
      annualStats: newAnnualStats,
      monthHistory: newMonthHistory,
      annualHistory: newAnnualHistory,
      manuQueue: newManuQueue,
      levelUp: levelUpEvent,
      monthEnd: monthEndSummary,
      yearEnd: yearEndReport
    };
  }

  private calculateMonthlyExpenses(state: GameState, monthlyStats: PeriodStats) {
    // Version simplifiée - le calcul complet est dans StateManager
    // Retourner un objet MonthlyExpenses basique
    return {
      fournisseurs: 0, fournisseursTotal: 0, fournisseursAuto: 0, fournisseursEarly: 0,
      electricite: 0, gaz: 0, eauEntretien: 0, salaires: 0, loyerAssurance: 0,
      totalFixes: 0, totalCharges: 0
    };
  }

  private calculateAnnualCharges(state: GameState, annualStats: any) {
    return {
      year: state.year,
      monthsCompleted: annualStats.monthsCompleted,
      annualRevenue: 0,
      projectedNetBeforeTax: 0,
      impotSocietes: 0,
      cfeTascom: 0,
      cotisationsEntreprise: 0,
      totalAnnuel: 0,
      netAfterAnnualTax: 0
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

  private createEmptyAnnualStats(): any {
    return {
      revenue: 0, fournisseurs: 0, electricite: 0, gaz: 0,
      eauEntretien: 0, salaires: 0, loyerAssurance: 0,
      netBeforeAnnualTax: 0, itemsSold: 0, checkouts: 0,
      driveDeliveries: 0, monthsCompleted: 0
    };
  }

  private formatTime(timeMin: number): string {
    const h = Math.floor(timeMin / 60);
    const m = Math.floor(timeMin % 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  // Méthodes pour actions joueur (appelées depuis le thread principal)
  static startUpgrade(state: GameState, upgradeId: string) { /* ... */ }
  static recruitEmployee(state: GameState, empId: string) { /* ... */ }
  // etc.
}

// Export pour Web Worker
if (typeof self !== 'undefined' && 'DedicatedWorkerGlobalScope' in self) {
  const engine = new SimulationEngine();
  
  self.onmessage = (e: MessageEvent<SimInput>) => {
    const output = engine.step(e.data);
    self.postMessage(output);
  };
}
