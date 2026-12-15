// src/game/ui/components/VirtualList.ts
export interface VirtualListOptions<T> {
  itemHeight: number;
  renderItem: (item: T, index: number) => HTMLElement;
  getKey: (item: T) => string;
  overscan?: number;
  initialCount?: number;
  loadMoreCount?: number;
}

export class VirtualList<T> {
  private container: HTMLElement;
  private options: VirtualListOptions<T>;
  private items: T[] = [];
  private shownCount: number;
  private scrollContainer: HTMLDivElement;
  private contentContainer: HTMLDivElement;
  private renderedItems: Map<string, HTMLElement> = new Map();
  private lastScrollTop = 0;
  private rafId: number | null = null;
  private itemPool: HTMLElement[] = [];

  constructor(container: HTMLElement, options: VirtualListOptions<T>) {
    this.container = container;
    this.options = {
      overscan: 5,
      initialCount: 40,
      loadMoreCount: 40,
      ...options
    };
    this.shownCount = this.options.initialCount!;
    this.init();
  }

  private init(): void {
    this.container.innerHTML = `
      <div class="virtual-list-scroll" style="overflow-y: auto; height: 100%; position: relative;">
        <div class="virtual-list-content" style="position: relative; width: 100%;"></div>
      </div>
    `;
    
    this.scrollContainer = this.container.querySelector('.virtual-list-scroll')!;
    this.contentContainer = this.container.querySelector('.virtual-list-content')!;
    
    this.scrollContainer.addEventListener('scroll', () => this.onScroll());
  }

  setItems(items: T[]): void {
    this.items = items;
    this.shownCount = Math.min(this.options.initialCount!, items.length);
    this.render();
  }

  loadMore(count?: number): void {
    this.shownCount = Math.min(this.items.length, this.shownCount + (count || this.options.loadMoreCount!));
    this.render();
  }

  getShownCount(): number {
    return this.shownCount;
  }

  private onScroll(): void {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(() => this.render());
  }

  private render(): void {
    const scrollTop = this.scrollContainer.scrollTop;
    const containerHeight = this.scrollContainer.clientHeight;
    const itemHeight = this.options.itemHeight;
    const overscan = this.options.overscan!;
    
    const startIndex = Math.max(0, Math.floor(scrollTop / itemHeight) - overscan);
    const endIndex = Math.min(
      this.shownCount,
      Math.ceil((scrollTop + containerHeight) / itemHeight) + overscan
    );
    
    // Mettre à jour la hauteur du contenu
    this.contentContainer.style.height = `${this.shownCount * itemHeight}px`;
    
    // Nettoyer les éléments hors vue
    const visibleKeys = new Set<string>();
    for (let i = startIndex; i < endIndex; i++) {
      if (i >= this.items.length) break;
      visibleKeys.add(this.options.getKey(this.items[i]));
    }
    
    // Recycler les éléments non visibles
    this.renderedItems.forEach((el, key) => {
      if (!visibleKeys.has(key)) {
        this.itemPool.push(el);
        el.remove();
        this.renderedItems.delete(key);
      }
    });
    
    // Créer/mettre à jour les éléments visibles
    const fragment = document.createDocumentFragment();
    for (let i = startIndex; i < endIndex; i++) {
      if (i >= this.items.length) break;
      const item = this.items[i];
      const key = this.options.getKey(item);
      let el = this.renderedItems.get(key);
      
      if (!el) {
        el = this.itemPool.pop() || document.createElement('div');
        this.renderedItems.set(key, el);
      }
      
      // Mettre à jour le contenu
      el.innerHTML = '';
      el.appendChild(this.options.renderItem(item, i));
      el.style.position = 'absolute';
      el.style.top = `${i * itemHeight}px`;
      el.style.left = '0';
      el.style.right = '0';
      el.style.height = `${itemHeight}px`;
      
      fragment.appendChild(el);
    }
    
    this.contentContainer.appendChild(fragment);
    this.lastScrollTop = scrollTop;
  }

  destroy(): void {
    this.scrollContainer.removeEventListener('scroll', () => this.onScroll());
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.renderedItems.clear();
    this.itemPool.length = 0;
  }
}
