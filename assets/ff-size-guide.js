/* Furflaps size guide finder. Reads each size card's neck range (in cm) from
   its data attributes, recommends the size whose range holds the typed
   number, preferring the one where it sits closest to the middle, and
   switches every number on the page between cm and in. */

if (!customElements.get('ff-size-guide')) {
  customElements.define(
    'ff-size-guide',
    class FfSizeGuide extends HTMLElement {
      connectedCallback() {
        this.input = this.querySelector('[data-neck]');
        this.unitButtons = Array.from(this.querySelectorAll('[data-unit-button]'));
        this.resultTitle = this.querySelector('[data-result-title]');
        this.resultBody = this.querySelector('[data-result-body]');
        this.hint = this.resultBody ? this.resultBody.textContent : '';
        this.sizes = Array.from(this.querySelectorAll('[data-size]')).map((card) => ({
          card,
          letter: card.dataset.letter,
          name: card.dataset.name,
          min: parseFloat(card.dataset.min),
          max: parseFloat(card.dataset.max),
          marker: card.querySelector('[data-marker]'),
          bar: card.querySelector('.ff-sg__bar'),
        }));
        if (!this.input) return;

        this.input.addEventListener('input', () => this.update());
        this.unitButtons.forEach((button) => {
          button.addEventListener('click', () => this.setUnit(button.dataset.unitButton));
        });
      }

      get unit() {
        return this.dataset.unit === 'in' ? 'in' : 'cm';
      }

      setUnit(unit) {
        if (unit === this.unit) return;
        const value = parseFloat(this.input.value);
        if (!Number.isNaN(value)) {
          const converted = unit === 'in' ? value / 2.54 : value * 2.54;
          this.input.value = String(Math.round(converted * 10) / 10);
        }
        this.dataset.unit = unit;
        this.unitButtons.forEach((button) => {
          button.setAttribute('aria-pressed', button.dataset.unitButton === unit);
        });
        this.update();
      }

      update() {
        const raw = parseFloat(this.input.value);
        const has = !Number.isNaN(raw) && raw > 0;
        const cm = has ? (this.unit === 'in' ? raw * 2.54 : raw) : null;

        const fits = has ? this.sizes.filter((size) => cm >= size.min && cm <= size.max) : [];
        let pick = null;
        fits.forEach((size) => {
          const distance = Math.abs(cm - (size.min + size.max) / 2);
          if (!pick || distance < pick.distance) pick = { size, distance };
        });
        const best = pick ? pick.size : null;

        this.sizes.forEach((size) => {
          size.card.classList.toggle('is-fit', size === best);
          if (!size.marker || !size.bar) return;
          const lo = parseFloat(size.bar.dataset.lo);
          const span = parseFloat(size.bar.dataset.span);
          const onScale = has && cm >= lo && cm <= lo + span;
          size.marker.hidden = !onScale;
          if (onScale) size.marker.style.left = `${((cm - lo) / span) * 100}%`;
        });

        this.showResult(has, raw, cm, best, fits);
      }

      showResult(has, raw, cm, best, fits) {
        if (!this.resultTitle || !this.resultBody) return;
        if (!has) {
          this.resultTitle.hidden = true;
          this.resultBody.textContent = this.hint;
          return;
        }

        const shown = `${Math.round(raw * 10) / 10} ${this.unit}`;
        const smallest = Math.min(...this.sizes.map((size) => size.min));
        const largest = Math.max(...this.sizes.map((size) => size.max));
        let title;
        let body;

        if (best) {
          const others = fits.filter((size) => size !== best).map((size) => size.letter);
          title = `Size ${best.letter} · ${best.name}`;
          body = others.length
            ? `${shown} also fits ${others.join(' and ')}, but you sit closest to the middle of ${best.letter}, so there’s room to adjust either way.`
            : `${shown} sits inside the ${best.letter} range.`;
        } else if (cm < smallest) {
          title = 'Smaller than our smallest size';
          body = `${shown} is under ${smallest} cm. Send us the measurement and we’ll help.`;
        } else {
          title = 'Larger than our largest size';
          body = `${shown} is over ${largest} cm. Send us the measurement and we’ll help.`;
        }

        this.resultTitle.textContent = title;
        this.resultTitle.hidden = false;
        this.resultBody.textContent = body;
      }
    }
  );
}
