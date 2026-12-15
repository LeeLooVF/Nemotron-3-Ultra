// src/game/ui/screens/ProduitsScreen.ts
import { GameState, ProductConfig, ProductFilterStatus } from '../../types';
import { products, departments } from '../../config';
import { VirtualList } from '../components/VirtualList';
import { ProductCard } from '../components/ProductCard';
import { StateManager } from '../../engine/StateManager';
import { EventBus } from '../../engine/EventBus';

export class ProduitsScreen {
  private container: HTMLElement;
  private stateManager: StateManager;
  private eventBus: EventBus;
  private virtualList: VirtualList<ProductConfig>;
  private searchInput: HTMLInputElement;
  private filterDept: string = 'all';
  private filterStatus: ProductFilterStatus = 'all';
  private searchQuery: string = '';
  private filteredProducts: ProductConfig[] = [];
  private lastStateHash = '';

  constructor(container: HTMLElement, stateManager: StateManager, eventBus: EventBus) {
    this.container = container;
    this.stateManager = stateManager;
    this.eventBus = eventBus;
    this.init();
  }

  private init(): void {
    this.container.innerHTML = this.getTemplate();
    this.bindElements();
    this.bindEvents();
    this.updateFilterOptions();
    this.render();
  }

  private getTemplate(): string {
    return `
      <div class="produits-screen">
        <div class="screen-header">
          <h2>📦 Produits <span class="count">${this.stateManager.getImplantedCount()}/${products.length}</span></h2>
          <div class="xp-bar">
            <div class="xp-fill" style="width: ${this.getXPPercent()}%"></div>
            <span>Niv. ${this.stateManager.getState().storeLevel} — XP ${this.getXPDisplay()}</span>
          </div>
        </div>
        
        <div class="filters-row">
          <input type="search" class="search-input" placeholder="🔍 Rechercher (nom ou #)..." />
          
          <div class="filter-group status">
            <button class="filter-pill active" data-status="all">Tous</button>
            <button class="filter-pill" data-status="implanted">En rayon</button>
            <button class="filter-pill" data-status="unlocked">Débloqués</button>
            <button class="filter-pill" data-status="locked">Verrouillés</button>
          </div>
          
          <div class="filter-group dept" id="deptFilters"></div>
        </div>
        
        <div class="virtual-list-container" id="productList"></div>
        
        <div class="load-more" id="loadMore" style="display: none;">
          <button class="btn-primary">Afficher +40</button>
        </div>
      </div>
    `;
  }

  private bindElements(): void {
    this.searchInput = this.container.querySelector('.search-input')!;
    const listContainer = this.container.querySelector('#productList')!;
    
    this.virtualList = new VirtualList(listContainer, {
      itemHeight: 84,
      renderItem: (product, index) => this.renderProductCard(product, index),
      getKey: (p) => p.id,
      overscan: 5
    });
  }

  private bindEvents(): void {
    // Recherche avec debounce
    let searchTimeout: number;
    this.searchInput.addEventListener('input', (e) => {
      clearTimeout(searchTimeout);
      searchTimeout = window.setTimeout(() => {
        this.searchQuery = (e.target as HTMLInputElement).value.toLowerCase().trim();
        this.applyFilters();
      }, 150);
    });

    // Filtres statut
    this.container.querySelectorAll('[data-status]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.filterStatus = (btn as HTMLElement).dataset.status as ProductFilterStatus;
        this.updateFilterButtons();
        this.applyFilters();
      });
    });

    // Load more
    this.container.querySelector('#loadMore')?.addEventListener('click', () => {
      this.virtualList.loadMore(40);
    });

    // Écouter changements d'état
    this.eventBus.on('state-changed', () => this.onStateChanged());
  }

  private updateFilterOptions(): void {
    const deptContainer = this.container.querySelector('#deptFilters')!;
    const aisleDepts = departments.filter(d => d.type !== 'global' && d.type !== 'service');
    
    deptContainer.innerHTML = `
      <button class="filter-pill active" data-dept="all">🛒 Tous</button>
      ${aisleDepts.map(d => `
        <button class="filter-pill" data-dept="${d.id}">${d.icon} ${d.short}</button>
      `).join('')}
    `;

    deptContainer.querySelectorAll('[data-dept]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.filterDept = (btn as HTMLElement).dataset.dept!;
        deptContainer.querySelectorAll('[data-dept]').forEach(b => b.classList.toggle('active', b === btn));
        this.applyFilters();
      });
    });
  }

  private applyFilters(): void {
    const state = this.stateManager.getState();
    const storeLevel = state.storeLevel;
    
    this.filteredProducts = products.filter(p => {
      // Filtre département
      if (this.filterDept !== 'all' && p.dept !== this.filterDept) return false;
      
      const implanted = state.products[p.id]?.implanted || false;
      const locked = storeLevel < p.unlockLvl;
      
      // Filtre statut
      if (this.filterStatus === 'implanted' && !implanted) return false;
      if (this.filterStatus === 'unlocked' && (locked || implanted)) return false;
      if (this.filterStatus === 'locked' && !locked) return false;
      
      // Recherche
      if (this.searchQuery && !p.name.toLowerCase().includes(this.searchQuery) && !String(p.num).includes(this.searchQuery)) {
        return false;
      }
      
      return true;
    });
    
    this.virtualList.setItems(this.filteredProducts.slice(0, 40));
    this.updateLoadMoreButton();
    this.updateFilterButtons();
  }

  private renderProductCard(product: ProductConfig, index: number): HTMLElement {
    const state = this.stateManager.getState();
    const implanted = state.products[product.id]?.implanted || false;
    const locked = state.storeLevel < product.unlockLvl;
    const dept = departments.find(d => d.id === product.dept)!;
    const margin = product.sellPrice - product.buyPrice;
    
    const card = document.createElement('div');
    card.className = `product-card ${implanted ? 'implanted' : ''} ${locked ? 'locked' : ''}`;
    card.innerHTML = `
      <div class="product-thumb">
        <img src="/assets/items/p_${product.num}.webp" alt="${product.name}" loading="lazy" 
             onerror="this.style.display='none'; this.nextElementSibling.style.display='flex'">
        <span class="fallback-icon" style="display: none;">${product.icon}</span>
        ${implanted ? '<span class="implanted-badge">✓</span>' : ''}
      </div>
      <div class="product-info">
        <div class="product-name">
          <span class="product-num">#${product.num}</span>
          ${product.name}
          <span class="badge ${implanted ? 'badge-green' : locked ? 'badge-muted' : 'badge-amber'}">
            ${implanted ? 'En rayon' : `Niv. ${product.unlockLvl}`}
          </span>
        </div>
        <div class="product-meta">
          <span>${dept.icon} ${dept.short}</span>
          <span>💰 ${product.sellPrice.toFixed(2)} €</span>
          <span class="margin">📈 +${margin.toFixed(2)} € (${product.marginPct}%)</span>
        </div>
      </div>
      <button class="action-btn ${locked ? 'disabled' : implanted ? 'secondary' : 'primary'}" 
              data-product="${product.id}"
              ${locked ? 'disabled' : ''}>
        ${locked ? `🔒 Niv.${product.unlockLvl}` : implanted ? 'Retirer' : product.implantCost > 0 ? `Implanter (${product.implantCost} €)` : 'Implanter'}
      </button>
    `;
    
    card.querySelector('.action-btn')?.addEventListener('click', () => this.toggleProduct(product.id));
    return card;
  }

  private async toggleProduct(productId: string): Promise<void> {
    const product = products.find(p => p.id === productId);
    if (!product) return;
    
    const state = this.stateManager.getState();
    const implanted = state.products[productId]?.implanted || false;
    
    if (!implanted) {
      if (state.money < product.implantCost) {
        this.eventBus.emit('toast', { icon: '⚠️', text: `Fonds insuffisants (${product.implantCost} € requis)`, type: 'warning' });
        return;
      }
      this.stateManager.mutate(draft => {
        draft.money -= product.implantCost;
        if (!draft.products[productId]) draft.products[productId] = { implanted: false, dailySales: 0, weeklySales: 0, totalSales: 0 };
        draft.products[productId].implanted = true;
      });
      this.eventBus.emit('toast', { icon: '🛒', text: `${product.name} implanté en rayon !`, type: 'success' });
      this.eventBus.emit('product-implanted', { productId });
    } else {
      this.stateManager.mutate(draft => {
        draft.products[productId].implanted = false;
      });
      this.eventBus.emit('toast', { icon: '📦', text: `${product.name} retiré du rayon.`, type: 'info' });
      this.eventBus.emit('product-removed', { productId });
    }
    
    this.applyFilters();
  }

  private onStateChanged(): void {
    const state = this.stateManager.getState();
    const hash = `${state.storeLevel}-${state.money}-${Object.keys(state.products).filter(k => state.products[k].implanted).length}`;
    
    if (hash !== this.lastStateHash) {
      this.lastStateHash = hash;
      this.container.querySelector('.count')!.textContent = `${this.stateManager.getImplantedCount()}/${products.length}`;
      this.container.querySelector('.xp-fill')!.style.width = `${this.getXPPercent()}%`;
      (this.container.querySelector('.xp-bar span') as HTMLElement)!.textContent = `Niv. ${state.storeLevel} — XP ${this.getXPDisplay()}`;
      this.applyFilters();
    }
  }

  private updateFilterButtons(): void {
    this.container.querySelectorAll('[data-status]').forEach(btn => {
      btn.classList.toggle('active', (btn as HTMLElement).dataset.status === this.filterStatus);
    });
  }

  private updateLoadMoreButton(): void {
    const btn = this.container.querySelector('#loadMore') as HTMLElement;
    const shown = this.virtualList.getShownCount();
    btn.style.display = shown < this.filteredProducts.length ? 'block' : 'none';
    if (btn.style.display === 'block') {
      btn.querySelector('button')!.textContent = `Afficher +40 (${this.filteredProducts.length - shown} restants)`;
    }
  }

  private getXPPercent(): number {
    const state = this.stateManager.getState();
    const nextXP = this.stateManager.getXPForNextLevel(state.storeLevel);
    return Math.min(100, (state.xp / nextXP) * 100);
  }

  private getXPDisplay(): string {
    const state = this.stateManager.getState();
    const nextXP = this.stateManager.getXPForNextLevel(state.storeLevel);
    return `${state.xp.toLocaleString()} / ${nextXP.toLocaleString()}`;
  }

  render(): void {
    this.applyFilters();
  }

  destroy(): void {
    this.virtualList.destroy();
  }
}
