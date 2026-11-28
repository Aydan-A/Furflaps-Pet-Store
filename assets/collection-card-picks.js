// The collection grid uses the Our Favourite Sets card. This wrapper gives its
// size and colour radios the same behaviour as on the homepage: a pick points
// the card links and Add to cart at the variant with both picks, and a colour
// also swaps the image. It sits outside the part filtering and sorting
// replace, so it keeps listening after a re-render.
if (!customElements.get('hot-card-picks')) {
  class HotCardPicks extends HTMLElement {
    connectedCallback() {
      this.addEventListener('change', this.onChange);
    }

    disconnectedCallback() {
      this.removeEventListener('change', this.onChange);
    }

    onChange = (event) => {
      const input = event.target;
      const isColor = input.matches?.('.hot-card__color-input');
      if (!isColor && !input.matches?.('.hot-card__size-input')) return;
      const card = input.closest('.hot-week-picks__card');
      if (!card) return;

      const { imageSrc, imageSrcset } = input.dataset;
      const image = card.querySelector('.hot-card__image');
      if (isColor && image && imageSrc) {
        if (imageSrcset) image.srcset = imageSrcset;
        image.src = imageSrc;
      }

      const picked = Array.from(
        card.querySelectorAll('.hot-card__color-input:checked, .hot-card__size-input:checked'),
        (radio) => radio.value
      );
      let variants = [];
      try {
        variants = JSON.parse(card.querySelector('[data-card-variants]')?.textContent || '[]');
      } catch (error) {}
      const match = variants.find((variant) => picked.every((value) => variant.options.includes(value)));
      const url = match?.url || (isColor ? input.dataset.url : null);
      // The card's own Add to cart adds the picked pair; a sold-out pair
      // leaves the button disabled.
      const variantInput = card.querySelector('.product-variant-id');
      if (match && variantInput) {
        variantInput.value = match.id;
        const submit = card.querySelector('.hot-card__cart[type="submit"]');
        if (submit) submit.disabled = !match.available;
      }
      if (url) {
        card.querySelectorAll('[data-card-link]').forEach((link) => {
          link.href = url;
        });
      }
    };
  }

  customElements.define('hot-card-picks', HotCardPicks);
}
