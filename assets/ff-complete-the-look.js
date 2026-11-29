/* "Complete the look": loads the complementary products set in Search &
   Discovery once the section nears the viewport, and falls back to Shopify's
   related products when none are set. The section stays hidden when both
   come back empty. */

if (!customElements.get('ff-complete-the-look')) {
  class FfCompleteTheLook extends HTMLElement {
    connectedCallback() {
      if (this.querySelector('.ff-ctl__item')) return;
      this.observer = new IntersectionObserver(
        (entries) => {
          if (!entries[0].isIntersecting) return;
          this.observer.disconnect();
          this.load();
        },
        { rootMargin: '0px 0px 400px 0px' }
      );
      this.observer.observe(this);
    }

    disconnectedCallback() {
      this.observer?.disconnect();
    }

    async fetchIntent(intent) {
      const response = await fetch(`${this.dataset.url}&intent=${intent}`);
      const html = new DOMParser().parseFromString(await response.text(), 'text/html');
      const source = html.getElementById(this.id);
      return source?.querySelector('.ff-ctl__item') ? source : null;
    }

    async load() {
      try {
        let source = await this.fetchIntent('complementary');
        if (!source && this.dataset.fallback === 'true') source = await this.fetchIntent('related');
        if (source) {
          this.innerHTML = source.innerHTML;
          this.classList.add('is-loaded');
        }
      } catch (error) {
        console.error(error);
      }
    }
  }

  customElements.define('ff-complete-the-look', FfCompleteTheLook);
}
