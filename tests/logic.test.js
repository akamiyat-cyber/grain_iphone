import { describe, it, expect } from 'vitest';
import F3DLogic from '../src/logic.js';

const {
    addDays,
    formatDateISO,
    getBengaliDate,
    convertFieldSize,
    computeScheduleDates,
    DEFAULT_SETTINGS,
    CONVERSION_RATES
} = F3DLogic;

describe('addDays', () => {
    it('adds positive days, including month rollover', () => {
        expect(formatDateISO(addDays(new Date(2024, 0, 30), 5))).toBe('2024-2-04'.replace('2-04', '02-04'));
    });

    it('adds negative days, including month/year rollover', () => {
        const result = addDays(new Date(2024, 0, 1), -1);
        expect(formatDateISO(result)).toBe('2023-12-31');
    });

    it('parses string offsets like form inputs provide', () => {
        const result = addDays(new Date(2024, 0, 1), '10');
        expect(formatDateISO(result)).toBe('2024-01-11');
    });
});

describe('formatDateISO', () => {
    it('zero-pads month and day', () => {
        expect(formatDateISO(new Date(2024, 0, 5))).toBe('2024-01-05');
    });
});

describe('convertFieldSize', () => {
    it('round-trips ha -> bigha -> ha', () => {
        const bigha = convertFieldSize(1, 'ha', 'bigha');
        expect(bigha).toBeCloseTo(1 / CONVERSION_RATES.bigha, 10);
        const back = convertFieldSize(bigha, 'bigha', 'ha');
        expect(back).toBeCloseTo(1, 10);
    });

    it('converts decimal to ha using the documented rate', () => {
        expect(convertFieldSize(1, 'decimal', 'ha')).toBeCloseTo(0.004047, 10);
    });
});

describe('getBengaliDate', () => {
    it('returns empty string for falsy input', () => {
        expect(getBengaliDate('', 'en')).toBe('');
        expect(getBengaliDate(null, 'en')).toBe('');
    });

    it('maps Boishakh 1 (April 14) to day 1 in English', () => {
        expect(getBengaliDate('2024-04-14', 'en')).toBe('1 Boishakh');
    });

    it('maps the day before Boishakh 1 to Chaitra of the previous Bangla year', () => {
        // April 13, 2024 is the last day of the Bangla year that started April 14, 2023.
        expect(getBengaliDate('2024-04-13', 'en')).toBe('29 Chaitra');
    });

    it('renders Bengali digits, including 7/8/9, when lang is bn', () => {
        // April 20, 2024 -> Boishakh 7 (April 14 = Boishakh 1)
        expect(getBengaliDate('2024-04-20', 'bn')).toBe('৭ বৈশাখ');
        // April 21 -> Boishakh 8, April 22 -> Boishakh 9
        expect(getBengaliDate('2024-04-21', 'bn')).toBe('৮ বৈশাখ');
        expect(getBengaliDate('2024-04-22', 'bn')).toBe('৯ বৈশাখ');
    });

    it('forces Bengali output regardless of lang when forceBengali is set', () => {
        expect(getBengaliDate('2024-04-14', 'en', true)).toBe('১ বৈশাখ');
    });

    it('shifts the Chaitra end date by one day when the Gregorian leap day falls in the Bangla year', () => {
        // The Bangla year starting April 14, 2024 spans Feb 29, 2025 (2024 is
        // a leap year), which pushes its last day to "28 Chaitra" instead of
        // the "29 Chaitra" seen for a non-leap-spanning year (see test above).
        expect(getBengaliDate('2025-04-13', 'en')).toBe('28 Chaitra');
    });
});

describe('computeScheduleDates', () => {
    const settings = { ...DEFAULT_SETTINGS };

    it('derives the full cascade forward from a sowing date', () => {
        const { dates } = computeScheduleDates({ sowing: '2024-01-01' }, [], settings, false);

        expect(dates.tp).toBe('2024-02-10');           // sowing + 40
        expect(dates.md_start).toBe('2024-03-21');     // sowing + md_start_off (80)
        expect(dates.heading).toBe('2024-04-29');      // sowing + hd_das (119)

        expect(dates.p_start).toBe('2024-03-06');      // tp + p_start_off (25)
        expect(dates.p_end).toBe('2024-03-10');        // p_start + p_dur (4)

        expect(dates.md_end).toBe('2024-03-29');       // md_start + md_dur (8)
        expect(dates.pi_check_start).toBe('2024-03-27'); // md_start + pi_check_off (6)

        expect(dates.pi_flood_start).toBe('2024-04-04'); // heading - pi_off (25)
        expect(dates.pi_flood_end).toBe('2024-04-08');   // pi_flood_start + (pi_off - f3d_off) = +4
        expect(dates.f3d1).toBe('2024-04-08');           // = pi_flood_end
        expect(dates.f3d2).toBe('2024-04-15');
        expect(dates.f3d3).toBe('2024-04-22');
        expect(dates.f3d4).toBe('2024-04-29');
        expect(dates.f3d5).toBe('2024-05-06');
        expect(dates.f3d6).toBe('2024-05-13');
        expect(dates.f3d_end).toBe('2024-05-20');        // f3d6 + 7
        expect(dates.last_irr).toBe('2024-05-21');       // f3d_end + 1

        expect(dates.harvest).toBe('2024-05-27');        // heading + hv_off (28)
    });

    it('back-calculates sowing from a known heading date', () => {
        const { dates } = computeScheduleDates({ heading: '2024-04-29' }, [], settings, false);
        expect(dates.sowing).toBe('2024-01-01');
        expect(dates.tp).toBe('2024-02-10');
    });

    it('back-calculates sowing from transplanting (tp) when heading is unknown', () => {
        const { dates } = computeScheduleDates({ tp: '2024-02-10' }, [], settings, false);
        expect(dates.sowing).toBe('2024-01-01');
        expect(dates.heading).toBe('2024-04-29');
    });

    it('does not overwrite manually-locked fields, but still records the auto-calculated value', () => {
        const { dates, autoDates } = computeScheduleDates(
            { sowing: '2024-01-01', tp: '2024-02-15' },
            ['tp'],
            settings,
            false
        );

        // Manual override is preserved...
        expect(dates.tp).toBe('2024-02-15');
        // ...but the value it *would* have been is still tracked for the "Calc:" hint.
        expect(autoDates.tp).toBe('2024-02-10');

        // Downstream fields cascade from the manual tp value, not the auto one.
        expect(dates.p_start).toBe('2024-03-11'); // manual tp (02-15) + p_start_off (25)
    });

    it('uses the manual Young Panicle (yp) date for PI flooding when useYp is true', () => {
        const base = { sowing: '2024-01-01', yp: '2024-04-01' };

        const withoutYp = computeScheduleDates(base, [], settings, false);
        const withYp = computeScheduleDates(base, [], settings, true);

        expect(withoutYp.dates.pi_flood_start).toBe('2024-04-04'); // heading - pi_off
        expect(withYp.dates.pi_flood_start).toBe('2024-04-01');    // overridden by yp date

        // Downstream f3d cascade shifts accordingly.
        expect(withYp.dates.pi_flood_end).toBe('2024-04-05');
        expect(withYp.dates.f3d1).toBe('2024-04-05');
    });

    it('returns an empty result when no anchor dates are provided', () => {
        const { dates, autoDates } = computeScheduleDates({}, [], settings, false);
        expect(dates).toEqual({});
        expect(autoDates).toEqual({});
    });

    it('respects custom offset settings', () => {
        const customSettings = { ...DEFAULT_SETTINGS, hd_das: 100, hv_off: 30 };
        const { dates } = computeScheduleDates({ sowing: '2024-01-01' }, [], customSettings, false);
        expect(dates.heading).toBe('2024-04-10');  // sowing + 100
        expect(dates.harvest).toBe('2024-05-10');  // heading + 30
    });
});
