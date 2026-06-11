// ==========================================
// 3F4D Pro Scheduler - Pure Scheduling Logic
// ==========================================
// This module contains the framework-free date/calendar logic used by
// index.html. It is loaded both as a plain <script> (exposing
// `window.F3DLogic`) and as a CommonJS module for unit tests.
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.F3DLogic = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // Conversion Rates (Base: ha)
    const CONVERSION_RATES = {
        ha: 1,
        a: 0.01,
        bigha: 0.1335,
        decimal: 0.004047
    };

    const DEFAULT_SETTINGS = {
        p_dur: 4, md_dur: 8, pi_check_off: 6, hd_das: 119, pi_off: 25, f3d_off: 21, hv_off: 28,
        p_start_off: 25, md_start_off: 80
    };

    // Order matches the schedule table / cascade dependency order.
    const dateKeys = [
        { id: 'sowing', type: 'base' },
        { id: 'tp', type: 'base' },
        { id: 'p_start', type: 'pitan' },
        { id: 'p_end', type: 'pitan' },
        { id: 'md_start', type: 'md' },
        { id: 'pi_check_start', type: 'md' },
        { id: 'md_end', type: 'md' },
        { id: 'pi_flood_start', type: 'pi' },
        { id: 'pi_flood_end', type: 'pi' },
        { id: 'f3d1', type: 'f3d' },
        { id: 'f3d2', type: 'f3d' },
        { id: 'f3d3', type: 'f3d' },
        { id: 'heading', type: 'heading' },
        { id: 'f3d4', type: 'f3d' },
        { id: 'f3d5', type: 'f3d' },
        { id: 'f3d6', type: 'f3d' },
        { id: 'f3d_end', type: 'f3d' },
        { id: 'last_irr', type: 'base' },
        { id: 'harvest', type: 'base' }
    ];

    function addDays(d, n) {
        const res = new Date(d);
        res.setDate(res.getDate() + parseInt(n));
        return res;
    }

    function formatDateISO(d) {
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }

    const BENGALI_DIGITS = "০১২৩৪৫৬৭৮৯";
    const BENGALI_MONTHS_EN = ["Boishakh", "Joishtho", "Ashar", "Srabon", "Bhadro", "Ashshin", "Kartik", "Ogrohayon", "Poush", "Magh", "Falgun", "Chaitra"];
    const BENGALI_MONTHS_BN = ["বৈশাখ", "জ্যৈষ্ঠ", "আষাঢ়", "শ্রাবণ", "ভাদ্র", "আশ্বিন", "কার্তিক", "অগ্রহায়ণ", "পৌষ", "মাঘ", "ফাল্গুন", "চৈত্র"];

    // Converts a Gregorian (ISO) date string to its Bangla calendar
    // equivalent (Bangla New Year / Boishakh 1 falls on April 14).
    function getBengaliDate(gregorianDateStr, lang, forceBengali) {
        if (!gregorianDateStr) return "";
        const date = new Date(gregorianDateStr);

        let daysInMonth = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, 30, 30];

        const year = date.getFullYear();
        const isLeap = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
        if (isLeap) daysInMonth[10] = 31;

        let startOfBoishakh = new Date(year, 3, 14);
        if (date < startOfBoishakh) {
            startOfBoishakh = new Date(year - 1, 3, 14);
            const prevYear = year - 1;
            const isPrevLeap = (prevYear % 4 === 0 && prevYear % 100 !== 0) || (prevYear % 400 === 0);
            if (isPrevLeap) daysInMonth[10] = 31;
        }

        const diffTime = date - startOfBoishakh;
        let dayOfYear = Math.floor(diffTime / (1000 * 60 * 60 * 24));

        let currentMonth = 0;
        while (dayOfYear >= daysInMonth[currentMonth] && currentMonth < 11) {
            dayOfYear -= daysInMonth[currentMonth];
            currentMonth++;
        }

        const benDay = dayOfYear + 1;

        if (lang === 'bn' || forceBengali) {
            const benMonth = BENGALI_MONTHS_BN[currentMonth];
            const benDayStr = benDay.toString().replace(/\d/g, d => BENGALI_DIGITS[d]);
            return `${benDayStr} ${benMonth}`;
        } else {
            const benMonth = BENGALI_MONTHS_EN[currentMonth];
            return `${benDay} ${benMonth}`;
        }
    }

    // Converts a field size from one unit to another via the hectare base rate.
    function convertFieldSize(value, fromUnit, toUnit) {
        const valInHa = value * (CONVERSION_RATES[fromUnit] ?? 1);
        return valInHa / (CONVERSION_RATES[toUnit] ?? 1);
    }

    // Recomputes every derived schedule date from the farmer's manually
    // entered dates + offset settings. This is the pure "cascade" at the
    // heart of recalculate(): given the current `dates` (ISO strings keyed
    // by dateKeys id, plus optional 'yp'), the ids the user has manually
    // overridden (`manualKeys`), the offset `settings`, and whether the
    // "manual young panicle" date should drive PI flooding (`useYp`), it
    // returns:
    //  - dates: a copy of `dates` with all non-manual derived fields
    //           (re)computed
    //  - autoDates: the value each field *would* take if computed
    //           automatically (used to show "Calc: ..." hints even for
    //           manually-overridden fields)
    function computeScheduleDates(dates, manualKeys, settings, useYp) {
        const working = Object.assign({}, dates);
        const autoDates = {};
        manualKeys = manualKeys || [];
        settings = settings || {};

        const setV = (id, date) => {
            if (date instanceof Date && !isNaN(date)) {
                const dateStr = formatDateISO(date);
                autoDates[id] = dateStr;
                if (manualKeys.indexOf(id) === -1) {
                    working[id] = dateStr;
                }
            }
        };

        if (!working.sowing) {
            if (working.heading) {
                setV('sowing', addDays(new Date(working.heading), -parseInt(settings.hd_das)));
            } else if (working.tp) {
                setV('sowing', addDays(new Date(working.tp), -40));
            } else if (working.md_start) {
                setV('sowing', addDays(new Date(working.md_start), -parseInt(settings.md_start_off)));
            }
        }

        const sowing = working.sowing ? new Date(working.sowing) : null;
        if (sowing) {
            setV('tp', addDays(sowing, 40));
            setV('md_start', addDays(sowing, parseInt(settings.md_start_off)));
            setV('heading', addDays(sowing, settings.hd_das));
        }

        if (working.tp) {
            setV('p_start', addDays(new Date(working.tp), parseInt(settings.p_start_off)));
            if (working.p_start) {
                setV('p_end', addDays(new Date(working.p_start), settings.p_dur));
            }
        }

        if (working.md_start) {
            const mdStart = new Date(working.md_start);
            setV('md_end', addDays(mdStart, settings.md_dur));
            setV('pi_check_start', addDays(mdStart, settings.pi_check_off || 6));
        }

        if (working.heading) {
            const hd = new Date(working.heading);
            const piOff = parseInt(settings.pi_off);
            const f3dOff = parseInt(settings.f3d_off);

            if (useYp && working.yp) {
                setV('pi_flood_start', new Date(working.yp));
            } else {
                setV('pi_flood_start', addDays(hd, -piOff));
            }

            if (working.pi_flood_start) {
                setV('pi_flood_end', addDays(new Date(working.pi_flood_start), (piOff - f3dOff)));
            }

            if (working.pi_flood_end) {
                setV('f3d1', new Date(working.pi_flood_end));
            } else {
                setV('f3d1', addDays(hd, -f3dOff));
            }

            for (let i = 2; i <= 6; i++) {
                const prev = working['f3d' + (i - 1)];
                if (prev) setV('f3d' + i, addDays(new Date(prev), 7));
            }

            if (working.f3d6) {
                setV('f3d_end', addDays(new Date(working.f3d6), 7));
                if (working.f3d_end) {
                    setV('last_irr', addDays(new Date(working.f3d_end), 1));
                }
            }

            setV('harvest', addDays(hd, settings.hv_off));
        }

        return { dates: working, autoDates: autoDates };
    }

    return {
        CONVERSION_RATES: CONVERSION_RATES,
        DEFAULT_SETTINGS: DEFAULT_SETTINGS,
        dateKeys: dateKeys,
        addDays: addDays,
        formatDateISO: formatDateISO,
        getBengaliDate: getBengaliDate,
        convertFieldSize: convertFieldSize,
        computeScheduleDates: computeScheduleDates
    };
}));
