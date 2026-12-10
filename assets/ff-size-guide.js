/* Furflaps size guide finder. The size table is another section, so this
   reads every size row on the page: each row's neck range (in cm) comes from
   its data attributes. It highlights the size whose range holds the typed
   number, preferring the one where it sits closest to the middle, and
   switches every number on the page between cm and in through data-sg-unit
   on <html>. */

if (!customElements.get('ff-size-guide-finder')) {
  customElements.define(
    'ff-size-guide-finder',
    class FfSizeGuideFinder extends HTMLElement {
      connectedCallback() {
        this.input = this.querySelector('[data-neck]');
        this.unitButtons = Array.from(this.querySelectorAll('[data-unit-button]'));
        this.resultTitle = this.querySelector('[data-result-title]');
        this.resultBody = this.querySelector('[data-result-body]');
        this.hint = this.resultBody ? this.resultBody.textContent : '';
        this.sizes = Array.from(document.querySelectorAll('.ff-sg [data-size]')).map((row) => ({
          row,
          letter: row.dataset.letter,
          name: row.dataset.name,
          min: parseFloat(row.dataset.min),
          max: parseFloat(row.dataset.max),
        }));

        this.unitButtons.forEach((button) => {
          button.addEventListener('click', () => this.setUnit(button.dataset.unitButton));
        });
        if (this.input) this.input.addEventListener('input', () => this.update());
      }

      get unit() {
        return document.documentElement.dataset.sgUnit === 'in' ? 'in' : 'cm';
      }

      setUnit(unit) {
        if (unit === this.unit) return;
        const value = this.input ? parseFloat(this.input.value) : NaN;
        if (!Number.isNaN(value)) {
          const converted = unit === 'in' ? value / 2.54 : value * 2.54;
          this.input.value = String(Math.round(converted * 10) / 10);
        }
        document.documentElement.dataset.sgUnit = unit;
        this.unitButtons.forEach((button) => {
          button.setAttribute('aria-pressed', button.dataset.unitButton === unit);
        });
        this.update();
      }

      update() {
        if (!this.input) return;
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

        this.sizes.forEach((size) => size.row.classList.toggle('is-fit', size === best));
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
          title = `Your size: ${best.name} (${best.letter})`;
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
