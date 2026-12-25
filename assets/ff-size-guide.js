/* Furflaps size guide finder. The size table is another section, so this
   reads every size row on the page: each row's range (in cm) comes from its
   data attributes. It adds the section's room (data-room, in inches) to the
   typed neck size, highlights the size whose range holds the total,
   preferring the one where it sits closest to the middle, and switches every
   number on the page between cm and in through data-sg-unit on <html>.
   Everything is compared in the unit on screen, with ranges rounded as the
   table rounds them, so the finder never disagrees with the table. A found
   size also sets the collar cards under the result to that size's variant. */

if (!customElements.get('ff-size-guide-finder')) {
  customElements.define(
    'ff-size-guide-finder',
    class FfSizeGuideFinder extends HTMLElement {
      connectedCallback() {
        this.input = this.querySelector('[data-neck]');
        this.unitButtons = Array.from(this.querySelectorAll('[data-unit-button]'));
        this.resultTitle = this.querySelector('[data-result-title]');
        this.resultBody = this.querySelector('[data-result-body]');
        this.resultNote = this.querySelector('[data-result-note]');
        this.shop = this.querySelector('[data-shop]');
        this.collars = this.querySelector('[data-collars]');
        this.collarsSize = this.querySelector('[data-collars-size]');
        this.collarCards = Array.from(this.querySelectorAll('[data-collar]')).map((card) => {
          let variants = [];
          try {
            variants = JSON.parse(card.querySelector('[data-collar-variants]').textContent);
          } catch (error) {}
          return { card, variants };
        });
        this.roomIn = parseFloat(this.dataset.room) || 0;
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

      round(value) {
        return Math.round(value * 10) / 10;
      }

      /* A size's range as the table shows it in the current unit. */
      range(size) {
        if (this.unit === 'cm') return { min: size.min, max: size.max };
        return { min: this.round(size.min / 2.54), max: this.round(size.max / 2.54) };
      }

      /* 2 in is 5 cm on a tape, so the room is a whole number in cm. */
      get room() {
        return this.unit === 'in' ? this.roomIn : Math.round(this.roomIn * 2.54);
      }

      setUnit(unit) {
        if (unit === this.unit) return;
        const value = this.input ? parseFloat(this.input.value) : NaN;
        if (!Number.isNaN(value)) {
          const converted = unit === 'in' ? value / 2.54 : value * 2.54;
          this.input.value = String(this.round(converted));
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
        const neck = has ? this.round(raw) : null;
        const total = has ? this.round(neck + this.room) : null;

        const fits = has
          ? this.sizes.filter((size) => {
              const { min, max } = this.range(size);
              return total >= min && total <= max;
            })
          : [];
        let pick = null;
        fits.forEach((size) => {
          const { min, max } = this.range(size);
          const distance = Math.abs(total - (min + max) / 2);
          if (!pick || distance < pick.distance) pick = { size, distance };
        });
        const best = pick ? pick.size : null;

        this.sizes.forEach((size) => size.row.classList.toggle('is-fit', size === best));
        this.showResult(has, neck, total, best, fits);
      }

      /* Sets every collar card to the found size: the first variant with that
         size is the one in the product's own colour. Returns whether any
         collar comes in the size. */
      showCollars(best) {
        if (!this.collars) return false;
        const wanted = best ? best.name.trim().toLowerCase() : null;
        let shown = 0;

        this.collarCards.forEach(({ card, variants }) => {
          const match = wanted
            ? variants.find((variant) => variant.options.some((option) => option.trim().toLowerCase() === wanted))
            : null;
          card.hidden = !match;
          if (!match) return;
          shown += 1;

          const input = card.querySelector('[name="id"]');
          if (input.value === String(match.id) && card.dataset.set) return;
          card.dataset.set = 'true';
          input.value = match.id;
          card.querySelector('[data-collar-link]').href = match.url;
          card.querySelector('[data-collar-price]').innerHTML = match.price;

          const button = card.querySelector('[data-collar-add]');
          const text = button.querySelector('[data-collar-add-text]');
          text.dataset.add = text.dataset.add || text.textContent;
          text.textContent = match.available ? text.dataset.add : text.dataset.soldOut;
          button.disabled = !match.available;
          const error = card.querySelector('.product-form__error-message-wrapper');
          if (error) error.hidden = true;
        });

        this.collars.hidden = shown === 0;
        if (best && this.collarsSize) this.collarsSize.textContent = `${best.name} (${best.letter})`;
        return shown > 0;
      }

      showResult(has, neck, total, best, fits) {
        if (!this.resultTitle || !this.resultBody) return;
        const showsCollars = this.showCollars(best);
        if (this.shop) this.shop.hidden = !best || showsCollars;
        if (this.resultNote) this.resultNote.hidden = true;
        if (!has || !this.sizes.length) {
          this.resultTitle.hidden = true;
          this.resultBody.textContent = this.hint;
          return;
        }

        const { unit, room } = this;
        const ranges = this.sizes.map((size) => this.range(size));
        const smallest = this.round(Math.min(...ranges.map((range) => range.min)) - room);
        const largest = this.round(Math.max(...ranges.map((range) => range.max)) - room);
        let title;
        let body;

        if (best) {
          const { min, max } = this.range(best);
          const others = fits.filter((size) => size !== best).map((size) => size.letter);
          title = `Your size: ${best.name} (${best.letter})`;
          body = others.length
            ? `${total} ${unit} also fits ${others.join(' and ')}, but it sits closest to the middle of ${best.letter}, so there’s room to adjust either way.`
            : `${total} ${unit} sits inside the ${best.letter} range (${min}–${max} ${unit}).`;
        } else if (total < smallest + room) {
          title = 'Smaller than our smallest size';
          body = `Our smallest collar suits necks from ${smallest} ${unit}. Send us the measurement and we’ll help.`;
        } else if (total > largest + room) {
          title = 'Larger than our largest size';
          body = `Our largest collar suits necks up to ${largest} ${unit}. Send us the measurement and we’ll help.`;
        } else {
          title = 'Between our sizes';
          body = 'Send us the measurement and we’ll help you choose.';
        }

        this.resultTitle.textContent = title;
        this.resultTitle.hidden = false;
        this.resultBody.textContent = body;
        if (this.resultNote && room > 0) {
          const other = unit === 'in' ? `${Math.round(this.roomIn * 2.54)} cm` : `${this.roomIn} in`;
          this.resultNote.textContent = `Note: we added ${room} ${unit} (${other}) so the collar isn’t tight: ${neck} + ${room} = ${total} ${unit}.`;
          this.resultNote.hidden = false;
        }
      }
    }
  );
}
