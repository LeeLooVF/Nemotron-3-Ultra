// ============================================
// TYPES CENTRAUX - SuperMarket U Tycoon v2
// ============================================

// --- Énumérations ---
export enum DepartmentType {
  GLOBAL = 'global',
  AISLE = 'aisle',
  TRAD = 'trad',
  SERVICE = 'service'
}

export enum EmployeeRarity {
  COMMON = 'COMMUN',
  RARE = 'RARE',
  EPIC = 'EPIQUE',
  LEGENDARY = 'LEGENDAIRE'
}

export enum UpgradeCategory {
  RENOVATIONS = 'renovations',
  EXTERIOR = 'exterieur',
  GENERAL = 'general',
  EMPLOYEE_SPACE = 'employes_space',
  RESERVE = 'reserve',
  DRIVE = 'drive',
  CHECKOUTS = 'caisses',
  FRESH = 'frais',
  GROCERY = 'epicerie',
  PRODUCE = 'fruits_legumes',
  BAZAR = 'bazar',
  HYGIENE = 'hygiene',
  ALCOHOL = 'alcool',
  BUTCHERY = 'trad_boucherie',
  CHEESE = 'trad_fromagerie',
  FISH = 'trad_poissonnerie',
  DELI = 'trad_charcuterie',
  BAKERY = 'trad_boulangerie'
}

export enum GamePhase {
  PREP = 'PREP',       // 03:00 - 08:30
  OPEN = 'OPEN',       // 08:30 - 20:00
  CLOSED = 'CLOSED'    // 20:00 - 03:00
}

export enum EmployeeSkillTier {
  BRONZE = 0,
  SILVER = 1,
  GOLD = 2,
  PLATINUM = 3,
  DIAMOND = 4
}

// --- Interfaces de Configuration ---

export interface DepartmentConfig {
  id: string;
  name: string;
  short: string;
  icon: string;
  color: string;
  type: DepartmentType;
  related: string[];
  baseStockCapacity: number;
  baseRestockSpeed: number;
  baseWasteRate: number;
}

export interface EmployeeConfig {
  id: string;
  name: string;
  specialty: string;
  rarity: EmployeeRarity;
  unlockLevel: number;
  starterOwned: boolean;
  img: string;
  driveId?: string;
  avatarColors: [string, string];
  basePower: number;
  powerPerStar: number;
  fragReq: number;
  stats: EmployeeBaseStats;
  statGrowth: EmployeeStatGrowth;
  bonusSales: number;
  bonusSalesGrowth: number;
  bonusMargin: number;
  bonusMarginGrowth: number;
  skill: EmployeeSkillConfig;
}

export interface EmployeeBaseStats {
  vitesse: number;
  qualite: number;
  endurance: number;
  efficacite: number;
  satisfaction: number;
  moral: number;
}

export interface EmployeeStatGrowth {
  vitesse: number;
  qualite: number;
  endurance: number;
  efficacite: number;
  satisfaction: number;
  moral: number;
}

export interface EmployeeSkillConfig {
  name: string;
  icon: string;
  desc: string;
  tiers: number[]; // Bonus % par tier (0-4)
}

export interface UpgradeConfig {
  id: string;
  cat: UpgradeCategory;
  dept: string;
  name: string;
  icon: string;
  maxLvl: number;
  baseCost: number;
  baseTime: number;
  costMult?: number;
  minStoreLevel?: number;
  isMajor?: boolean;
  effect: UpgradeEffect;
  desc: string;
}

export interface UpgradeEffect {
  attractiveness?: number;
  customerFlow?: number;
  satisfaction?: number;
  morale?: number;
  basketSize?: number;
  checkoutSpeed?: number;
  checkoutCap?: number;
  driveSpeed?: number;
  driveCap?: number;
  driveValue?: number;
  globalSalesMult?: number;
  globalMarginBonus?: number;
  restockSpeed?: number;
  stockCap?: number;
  wasteRed?: number;
  marginBonus?: number;
  salesMult?: number;
  deliverySpeed?: number;
  reserveCap?: number;
  allDeptStockCap?: number;
  elecReduction?: number;
  gasReduction?: number;
}

export interface ProductConfig {
  id: string;
  num: number;
  name: string;
  dept: string;
  icon: string;
  buyPrice: number;
  sellPrice: number;
  marginPct: number;
  unlockLvl: number;
  implantCost: number;
  starter: boolean;
  rarity: 'common' | 'uncommon' | 'rare' | 'epic';
  tags: string[];
}

// --- État du Jeu (Immuable avec Immer) ---

export interface GameState {
  // Méta
  version: number;
  lastSaved: number;
  playtime: number; // secondes
  
  // Progression
  money: number;
  xp: number;
  storeLevel: number;
  
  // Temps
  day: number;
  month: number;
  year: number;
  timeMin: number; // minutes depuis 00:00 (180 = 03:00)
  speedMult: 1 | 2 | 5 | 10;
  paused: boolean;
  
  // Ressources
  reserveStock: number;
  maxReserveCapacity: number;
  
  // Systèmes
  upgrades: Record<string, number>; // upgradeId -> level (1-based)
  employees: Record<string, EmployeeState>;
  products: Record<string, ProductState>;
  stocks: Record<string, number>; // deptId -> quantity
  
  // Files d'attente
  manuQueue: ManuJob[];
  pendingDeliveries: Delivery[];
  driveOrders: DriveOrder[];
  
  // Statistiques
  dailyStats: PeriodStats;
  monthlyStats: PeriodStats;
  annualStats: AnnualStats;
  monthHistory: MonthSummary[];
  annualHistory: AnnualSummary[];
  
  // UI
  ui: UIState;
}

export interface EmployeeState {
  owned: boolean;
  level: number;
  stars: number; // 0-5
  fragments: number;
  assignedDept: string | null;
  equipLevels: [number, number, number, number]; // 4 slots, 1-10
  totalXp: number;
}

export interface ProductState {
  implanted: boolean;
  dailySales: number;
  weeklySales: number;
  totalSales: number;
}

export interface ManuJob {
  id: string;
  upgradeId: string;
  name: string;
  dept: string;
  isMajor: boolean;
  targetLevel: number;
  totalTime: number;
  remainingTime: number;
  startedAt: number;
}

export interface Delivery {
  id: string;
  qty: number;
  totalTime: number;
  remainingTime: number;
  cost: number;
}

export interface DriveOrder {
  id: string;
  time: string; // HH:MM
  items: number;
  amount: number;
  status: 'preparing' | 'ready' | 'collected';
}

export interface PeriodStats {
  revenue: number;
  cogs: number;
  grossMargin: number;
  cashIn: number;
  itemsSold: number;
  checkouts: number;
  driveDeliveries: number;
  wasteLoss: number;
  suppliersPaidAuto: number;
  suppliersPaidEarly: number;
  byDept: Record<string, number>;
}

export interface AnnualStats {
  revenue: number;
  fournisseurs: number;
  electricite: number;
  gaz: number;
  eauEntretien: number;
  salaires: number;
  loyerAssurance: number;
  netBeforeAnnualTax: number;
  itemsSold: number;
  checkouts: number;
  driveDeliveries: number;
  monthsCompleted: number;
}

export interface MonthSummary {
  year: number;
  month: number;
  stats: PeriodStats;
  expenses: MonthlyExpenses;
  netResult: number;
  overdraft: boolean;
  timestamp: number;
}

export interface AnnualSummary {
  year: number;
  stats: AnnualStats;
  charges: AnnualCharges;
  netAfterTax: number;
  overdraft: boolean;
  timestamp: number;
}

export interface MonthlyExpenses {
  fournisseurs: number;
  fournisseursTotal: number;
  fournisseursAuto: number;
  fournisseursEarly: number;
  electricite: number;
  gaz: number;
  eauEntretien: number;
  salaires: number;
  loyerAssurance: number;
  totalFixes: number;
  totalCharges: number;
}

export interface AnnualCharges {
  year: number;
  monthsCompleted: number;
  annualRevenue: number;
  projectedNetBeforeTax: number;
  impotSocietes: number;
  cfeTascom: number;
  cotisationsEntreprise: number;
  totalAnnuel: number;
  netAfterAnnualTax: number;
}

export interface UIState {
  overlayLighting: boolean;
  overlayThermal: boolean;
  activeTab: TabId | null;
  activeUpgradeCat: UpgradeCategory;
  activeProdDept: string;
  activeProdStatus: ProductFilterStatus;
  prodSearchQuery: string;
  cameraTarget: CameraTarget;
  zoomLevel: number;
}

export type TabId = 'amelioration' | 'employes' | 'produits' | 'drive' | 'performance';
export type ProductFilterStatus = 'all' | 'implanted' | 'unlocked' | 'locked';
export type CameraTarget = 'magasin' | 'parking' | 'reserve' | 'drive' | 'employes' | 'global';

// --- Calculs Dérivés ---

export interface StoreMetrics {
  customerFlow: number;
  attractiveness: number;
  satisfaction: number;
  morale: number;
  basketSize: number;
  checkoutSpeed: number;
  checkoutCap: number;
  driveSpeed: number;
  driveCap: number;
  driveValue: number;
  globalRestock: number;
  globalSalesMult: number;
  globalMarginBonus: number;
  deptBonuses: Record<string, DeptBonus>;
}

export interface DeptBonus {
  salesMult: number;
  marginBonus: number;
  restockSpeed: number;
  wasteRed: number;
  staffCount: number;
}

export interface EmployeeComputedStats extends EmployeeBaseStats {
  salesBonus: number;
  marginBonus: number;
  skillBonusPct: number;
  spec: SpecializationInfo;
}

export interface SpecializationInfo {
  mult: number;
  status: 'unassigned' | 'specialty' | 'related' | 'offpost';
  label: string;
  badgeClass: string;
}

export interface ProfitabilityStatus {
  isProfitable: boolean;
  cashSafe: boolean;
  netMonth: number;
  marginRate: number;
  provisionNeeded: number;
  cashInMonth: number;
  grossMarginMonth: number;
}

// --- Events pour EventBus ---

export interface GameEvents {
  'state-changed': GameState;
  'toast': ToastEvent;
  'float-text': FloatTextEvent;
  'month-end': MonthSummary;
  'year-end': AnnualSummary;
  'day-end': { day: number; stats: PeriodStats };
  'level-up': { newLevel: number };
  'employee-hired': { empId: string };
  'employee-promoted': { empId: string; newStars: number };
  'upgrade-completed': { upgradeId: string; level: number };
  'product-implanted': { productId: string };
  'product-removed': { productId: string };
  'save-completed': void;
  'save-failed': Error;
}

export interface ToastEvent {
  icon: string;
  text: string;
  duration?: number;
  type?: 'info' | 'success' | 'warning' | 'error';
}

export interface FloatTextEvent {
  zone: string;
  text: string;
  color: string;
  duration?: number;
}

// --- Configuration Globale ---

export interface GameConfig {
  // Temps
  dayStartMin: number;      // 180 (03:00)
  dayOpenMin: number;       // 510 (08:30)
  dayCloseMin: number;      // 1200 (20:00)
  realSecondsPerGameDay: number; // 600 (10 min)
  
  // Économie
  supplierAutoPayRatio: number; // 0.85
  baseCustomerFlow: number;
  baseAttractiveness: number;
  baseSatisfaction: number;
  baseMorale: number;
  
  // Équilibrage
  xpCurveBase: number;
  xpCurveLinear: number;
  xpCurveExp: number;
  maxStoreLevel: number;
  
  // Employés
  maxEmployeeStars: number;
  maxEquipLevel: number;
  fragmentBaseCost: number;
  
  // Stocks
  baseReserveCapacity: number;
  baseDeptStockCapacity: number;
  wasteBaseRate: number;
  
  // Drive
  baseDriveCap: number;
  baseDriveSpeed: number;
  
  // Caisses
  baseCheckoutCap: number;
  baseCheckoutSpeed: number;
}

export const DEFAULT_GAME_CONFIG: GameConfig = {
  dayStartMin: 180,
  dayOpenMin: 510,
  dayCloseMin: 1200,
  realSecondsPerGameDay: 600,
  supplierAutoPayRatio: 0.85,
  baseCustomerFlow: 1.08,
  baseAttractiveness: 55,
  baseSatisfaction: 70,
  baseMorale: 75,
  xpCurveBase: 320,
  xpCurveLinear: 210,
  xpCurveExp: 45,
  maxStoreLevel: 50,
  maxEmployeeStars: 5,
  maxEquipLevel: 10,
  fragmentBaseCost: 280,
  baseReserveCapacity: 2000,
  baseDeptStockCapacity: 320,
  wasteBaseRate: 0.045,
  baseDriveCap: 3,
  baseDriveSpeed: 1.1,
  baseCheckoutCap: 4,
  baseCheckoutSpeed: 1.08
};
