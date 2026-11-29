/* Furflaps product page.
   product-info.js re-renders the price, picker and buttons when the colour
   changes, but only re-syncs the gallery's main list. The Furflaps gallery,
   the letter switcher and the sticky bar are all drawn for one colour, so
   after each change they are taken from the HTML product-info.js fetched. */

(() => {
  if (window.ffProductPage) return;
  window.ffProductPage = true;

  const replaceFrom = (html, id) => {
    const current = document.getElementById(id);
    const next = html.getElementById(id);
    if (!current || !next) return;
    // Same as product-info.js: a swapped-in part should not replay the
    // reveal-on-scroll animation.
    next.querySelectorAll('.scroll-trigger').forEach((element) => element.classList.add('scroll-trigger--cancel'));
    current.replaceWith(next);
  };

  const syncStickyBar = (html, sectionId) => {
    replaceFrom(html, `FfStickyAtcInfo-${sectionId}`);
    const button = document.getElementById(`FfStickyAtcButton-${sectionId}`);
    const next = html.getElementById(`FfStickyAtcButton-${sectionId}`);
    if (!button || !next) return;
    button.disabled = next.disabled;
    button.textContent = next.textContent;
  };

  if (typeof subscribe === 'function' && typeof PUB_SUB_EVENTS !== 'undefined') {
    subscribe(PUB_SUB_EVENTS.variantChange, ({ data }) => {
      const { sectionId, html } = data || {};
      if (!sectionId || !html) return;
      // A new <media-gallery> wires up its own thumbnails and slider when it
      // connects, which re-filling the old one would not do.
      replaceFrom(html, `MediaGallery-${sectionId}`);
      replaceFrom(html, `FfLetters-${sectionId}`);
      syncStickyBar(html, sectionId);
    });
  }

  if (customElements.get('ff-sticky-atc')) return;

  class FfStickyAtc extends HTMLElement {
    connectedCallback() {
      const sectionId = this.dataset.section;
      this.submit = document.getElementById(`ProductSubmitButton-${sectionId}`);
      this.button = this.querySelector(`#FfStickyAtcButton-${sectionId}`);
      this.setVisible(false);
      if (!this.submit || !this.button) return;

      this.onClick = () => this.submit.click();
      this.button.addEventListener('click', this.onClick);

      // Shown once the real button has scrolled up out of view, and hidden
      // again over the footer so the bar never covers its last links.
      this.pastButton = false;
      this.overFooter = false;
      this.footer = document.querySelector('.shopify-section-group-footer-group');
      this.observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.target === this.submit) {
            this.pastButton = !entry.isIntersecting && entry.boundingClientRect.top < 0;
          } else {
            this.overFooter = entry.isIntersecting;
          }
        });
        this.setVisible(this.pastButton && !this.overFooter);
      });
      this.observer.observe(this.submit);
      if (this.footer) this.observer.observe(this.footer);
    }

    disconnectedCallback() {
      this.observer?.disconnect();
      this.button?.removeEventListener('click', this.onClick);
    }

    setVisible(visible) {
      this.classList.toggle('is-visible', visible);
      this.inert = !visible;
      this.setAttribute('aria-hidden', String(!visible));
    }
  }

  customElements.define('ff-sticky-atc', FfStickyAtc);
})();
