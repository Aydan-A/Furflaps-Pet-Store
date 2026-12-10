/* Furflaps product tabs. Arrow keys move between tabs, a link to a tab's id
   (the "Size guide" link under the size picker) opens that tab and scrolls to
   it, and selecting a block in the theme editor opens its tab. */

if (!customElements.get('ff-product-tabs')) {
  customElements.define(
    'ff-product-tabs',
    class FfProductTabs extends HTMLElement {
      connectedCallback() {
        this.tabs = Array.from(this.querySelectorAll('[role="tab"]'));
        this.tabs.forEach((tab) => {
          tab.addEventListener('click', () => this.select(tab));
          tab.addEventListener('keydown', (event) => this.onKeydown(event, tab));
        });

        this.onLinkClick = (event) => {
          const link = event.target.closest('a[href^="#"]');
          if (!link) return;
          const tab = this.tabFor(link.getAttribute('href').slice(1));
          if (!tab) return;
          event.preventDefault();
          this.select(tab);
          this.reveal();
        };
        document.addEventListener('click', this.onLinkClick);

        this.addEventListener('shopify:block:select', (event) => {
          const panel = event.target.closest('[role="tabpanel"]');
          const tab = panel && this.tabs.find((item) => item.getAttribute('aria-controls') === panel.id);
          if (tab) this.select(tab);
        });

        const fromHash = this.tabFor(window.location.hash.slice(1));
        if (fromHash) this.select(fromHash);
      }

      disconnectedCallback() {
        document.removeEventListener('click', this.onLinkClick);
      }

      tabFor(id) {
        return id ? this.tabs.find((tab) => tab.id === id) : null;
      }

      select(tab, focus = false) {
        this.tabs.forEach((item) => {
          const selected = item === tab;
          item.setAttribute('aria-selected', selected);
          item.tabIndex = selected ? 0 : -1;
          const panel = document.getElementById(item.getAttribute('aria-controls'));
          if (panel) panel.hidden = !selected;
        });
        if (focus) tab.focus();
        tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }

      reveal() {
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        this.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      }

      onKeydown(event, tab) {
        const index = this.tabs.indexOf(tab);
        const last = this.tabs.length - 1;
        const next = {
          ArrowRight: index === last ? 0 : index + 1,
          ArrowLeft: index === 0 ? last : index - 1,
          Home: 0,
          End: last,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        this.select(this.tabs[next], true);
      }
    }
  );
}
