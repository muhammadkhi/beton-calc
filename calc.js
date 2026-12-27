/**
 * Расчёт доработки бетона без сервера.
 *
 * Денежные величины здесь не используются, но точность важна и для массы
 * цемента: JavaScript-числа с плавающей точкой могут ошибаться на границах
 * округления. Поэтому десятичные значения хранятся как целые BigInt и
 * десятичный масштаб. Логика повторяет calculations.py и validators.py.
 */

export const CLASSES = Object.freeze([
  7.5, 10, 12.5, 15, 20, 22.5, 25, 30, 35, 40, 45, 50, 55, 60,
]);

// Насыпная плотность цемента, кг/л. V1 = m1 / 3.1, результат — в литрах.
export const CEMENT_BULK_DENSITY = 3.1;
export const MAX_STEPS_UP = 3;
export const MAX_VOLUME_M3 = 2;
export const MAX_TOTAL_TIME_H = 6;
export const BLOCKED_UPGRADE_CLASSES = Object.freeze([50, 55, 60]);
export const ROUND_STEP_KG = 50;

// Справочник расхода цемента, кг/м³ (как CEMENT_CONTENT в constants.py).
export const CEMENT_CONTENT = Object.freeze({
  7.5: 135,
  10: 155,
  12.5: 155,
  15: 200,
  20: 230,
  22.5: 260,
  25: 280,
  30: 310,
  35: 340,
  40: 390,
  45: 440,
  50: 470,
  55: 530,
  60: 550,
});

export const VOLUME_ERROR =
  'Не удалось распознать объём. Введите число больше 0 в м³ ' +
  '(например, 1.5 или 1,5).';

export class CalcError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);
    this.name = 'CalcError';
    this.code = code;
  }
}

/**
 * Преобразовать десятичную строку в точное число units / 10^scale.
 * @param {unknown} raw
 * @param {{ signed?: boolean }} [options]
 * @returns {{ units: bigint, scale: number, text: string } | null}
 */
function parseDecimalText(raw, { signed = false } = {}) {
  if (typeof raw !== 'string') return null;

  let text = raw.trim().replace(',', '.');
  const pattern = signed ? /^-?\d+(?:\.\d+)?$/ : /^\d+(?:\.\d+)?$/;
  if (!pattern.test(text)) return null;

  let negative = text.startsWith('-');
  if (negative) text = text.slice(1);

  let [integerPart, fractionPart = ''] = text.split('.');
  integerPart = integerPart.replace(/^0+(?=\d)/, '');
  fractionPart = fractionPart.replace(/0+$/, '');
  const scale = fractionPart.length;
  const digits = `${integerPart}${fractionPart}` || '0';
  let units = BigInt(digits);
  if (negative && units !== 0n) units = -units;

  return { units, scale, text: formatScaled(units, scale) };
}

/**
 * Записать units / 10^scale в обычной десятичной форме без лишних нулей.
 * @param {bigint} units
 * @param {number} scale
 * @returns {string}
 */
function formatScaled(units, scale) {
  const negative = units < 0n;
  const absolute = negative ? -units : units;
  const digits = absolute.toString().padStart(scale + 1, '0');
  const integerPart =
    scale === 0 ? digits : digits.slice(0, digits.length - scale);
  const fractionPart =
    scale === 0 ? '' : digits.slice(-scale).replace(/0+$/, '');
  const text = fractionPart ? `${integerPart}.${fractionPart}` : integerPart;
  return negative ? `-${text}` : text;
}

/**
 * Привести string / number / bigint к точному десятичному виду.
 * @param {unknown} value
 * @param {string} field
 * @returns {{ units: bigint, scale: number, text: string }}
 */
function toDecimal(value, field) {
  if (typeof value === 'string') {
    const parsed = parseDecimalText(value, { signed: true });
    if (parsed) return parsed;
  } else if (typeof value === 'number' && Number.isFinite(value)) {
    const parsed = parseDecimalText(String(value), { signed: true });
    if (parsed) return parsed;
  } else if (typeof value === 'bigint') {
    return {
      units: value,
      scale: 0,
      text: formatScaled(value, 0),
    };
  }

  throw new CalcError(
    'CALCULATION_ERROR',
    `Некорректное ${field}: ${String(value)}`,
  );
}

/**
 * @param {{ units: bigint, scale: number }} decimal
 * @param {number} integer
 */
function compareWithInteger(decimal, integer) {
  const right = BigInt(integer) * 10n ** BigInt(decimal.scale);
  return decimal.units < right ? -1 : decimal.units > right ? 1 : 0;
}

/**
 * Разобрать объём остатка V: число > 0, точка или запятая.
 * @param {unknown} raw
 * @returns {string} нормализованная десятичная строка
 */
export function parseVolume(raw) {
  const decimal = parseDecimalText(raw);
  if (!decimal || decimal.units <= 0n) {
    throw new CalcError('INVALID_VOLUME', VOLUME_ERROR);
  }
  return decimal.text;
}

/**
 * Разобрать время в часах: число >= 0.
 * @param {unknown} raw
 * @param {string} [fieldName]
 * @returns {string}
 */
export function parseHours(raw, fieldName = 'время') {
  const message =
    `Не удалось распознать ${fieldName}. Введите число часов не меньше 0 ` +
    '(например, 2 или 2,5).';
  const decimal = parseDecimalText(raw);
  if (!decimal) {
    throw new CalcError('INVALID_HOURS', message);
  }
  return decimal.text;
}

/**
 * Проверить, что значение входит в CLASSES, и вернуть числовое значение марки.
 * @param {unknown} value
 * @returns {number}
 */
export function ensureClass(value) {
  const numeric =
    typeof value === 'number'
      ? value
      : typeof value === 'bigint'
        ? Number(value)
        : Number(value);
  const index = CLASSES.indexOf(numeric);
  if (index === -1) {
    throw new CalcError(
      'UNKNOWN_CLASS',
      `Марка ${String(value)} отсутствует в списке допустимых.`,
    );
  }
  return CLASSES[index];
}

/**
 * @param {unknown} value
 * @returns {number}
 */
export function classIndex(value) {
  return CLASSES.indexOf(ensureClass(value));
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function classLabel(value) {
  return `B${String(ensureClass(value))}`;
}

/**
 * @param {unknown} source
 * @param {unknown} target
 * @returns {'down' | 'equal' | 'up'}
 */
export function upgradeDirection(source, target) {
  const difference = classIndex(target) - classIndex(source);
  if (difference < 0) return 'down';
  if (difference === 0) return 'equal';
  return 'up';
}

/**
 * @param {unknown} source
 * @param {unknown} target
 * @returns {number}
 */
export function stepsUp(source, target) {
  return Math.max(0, classIndex(target) - classIndex(source));
}

/**
 * Проверить направление и лимит ступеней вверх.
 * @param {unknown} source
 * @param {unknown} target
 * @returns {'down' | 'equal' | 'up'}
 */
export function checkUpgrade(source, target) {
  const sourceIndex = classIndex(source);
  const targetIndex = classIndex(target);
  if (
    targetIndex > sourceIndex &&
    BLOCKED_UPGRADE_CLASSES.includes(CLASSES[targetIndex])
  ) {
    throw new CalcError(
      'HIGH_CLASS_UPGRADE_BLOCKED',
      'Доработка вверх на B50, B55 и B60 не выполняется',
    );
  }
  if (targetIndex - sourceIndex > MAX_STEPS_UP) {
    throw new CalcError(
      'TOO_MANY_STEPS_UP',
      'Доработка вверх возможна максимум на 3 класса выше исходного',
    );
  }
  if (targetIndex < sourceIndex) return 'down';
  if (targetIndex === sourceIndex) return 'equal';
  return 'up';
}

/**
 * Сложить два десятичных значения точно.
 * @param {{ units: bigint, scale: number }} left
 * @param {{ units: bigint, scale: number }} right
 * @returns {{ units: bigint, scale: number, text: string }}
 */
function addDecimals(left, right) {
  const scale = Math.max(left.scale, right.scale);
  const units =
    left.units * 10n ** BigInt(scale - left.scale) +
    right.units * 10n ** BigInt(scale - right.scale);
  return { units, scale, text: formatScaled(units, scale) };
}

/**
 * Запретить доработку при V > 2 м³ И t1 + t2 > 6 ч (неравенства строгие).
 * @param {unknown} volumeM3
 * @param {unknown} useTimeH
 * @param {unknown} [timeSinceMixH]
 */
export function checkVolumeAndTime(volumeM3, useTimeH, timeSinceMixH = '0') {
  const volume = toDecimal(volumeM3, 'значение объёма');
  const useTime = toDecimal(useTimeH, 'значение времени использования');
  const timeSinceMix = toDecimal(timeSinceMixH, 'значение t1');

  if (volume.units < 0n) {
    throw new CalcError('CALCULATION_ERROR', 'Объём не может быть отрицательным.');
  }
  if (useTime.units < 0n) {
    throw new CalcError(
      'CALCULATION_ERROR',
      'Время использования не может быть отрицательным.',
    );
  }
  if (timeSinceMix.units < 0n) {
    throw new CalcError('CALCULATION_ERROR', 'Время t1 не может быть отрицательным.');
  }
  const totalTime = addDecimals(timeSinceMix, useTime);
  if (
    compareWithInteger(volume, MAX_VOLUME_M3) > 0 &&
    compareWithInteger(totalTime, MAX_TOTAL_TIME_H) > 0
  ) {
    throw new CalcError(
      'VOLUME_TIME_RESTRICTION',
      'Остаток бетона лучше отправить в блоки.',
    );
  }
}

/**
 * @param {unknown} source
 * @param {unknown} target
 * @param {unknown} volumeM3
 * @param {unknown} useTimeH
 * @param {unknown} [timeSinceMixH]
 * @returns {'down' | 'equal' | 'up'}
 */
export function validateRequest(
  source,
  target,
  volumeM3,
  useTimeH,
  timeSinceMixH = '0',
) {
  const direction = checkUpgrade(source, target);
  checkVolumeAndTime(volumeM3, useTimeH, timeSinceMixH);
  return direction;
}

/**
 * @param {unknown} source
 * @param {unknown} target
 * @param {unknown} volumeM3
 */
function rawCementMassValue(source, target, volumeM3) {
  const sourceValue = ensureClass(source);
  const targetValue = ensureClass(target);
  const volume = toDecimal(volumeM3, 'значение объёма');
  if (volume.units < 0n) {
    throw new CalcError('CALCULATION_ERROR', 'Объём не может быть отрицательным.');
  }

  // m1 = 0.4 * B1 + (B2 - B1) * V, где B1 и B2 — расход цемента из
  // справочника CEMENT_CONTENT (кг/м³) для исходного и целевого классов.
  const sourceCement = CEMENT_CONTENT[sourceValue];
  const targetCement = CEMENT_CONTENT[targetValue];
  const scale = Math.max(1, volume.scale);
  const units =
    BigInt(sourceCement * 4) * 10n ** BigInt(scale - 1) +
    BigInt(targetCement - sourceCement) *
      volume.units *
      10n ** BigInt(scale - volume.scale);
  return {
    units,
    scale,
  };
}

/**
 * Рассчитать m1 по формуле 0.4 * B1 + (B2 - B1) * V (без округления).
 * B1 и B2 — расход цемента из CEMENT_CONTENT (кг/м³) для исходного
 * и целевого классов.
 * @param {unknown} source
 * @param {unknown} target
 * @param {unknown} volumeM3
 * @returns {string}
 */
export function rawCementMass(source, target, volumeM3) {
  const mass = rawCementMassValue(source, target, volumeM3);
  return formatScaled(mass.units, mass.scale);
}

/**
 * @param {{ units: bigint, scale: number }} mass
 * @param {number} stepKg
 * @returns {bigint}
 */
function ceilToStep(mass, stepKg) {
  const step = BigInt(stepKg) * 10n ** BigInt(mass.scale);
  return ((mass.units + step - 1n) / step) * BigInt(stepKg);
}

/**
 * Округлить массу вверх до кратного ROUND_STEP_KG (например, 51 -> 100).
 * @param {unknown} massKg
 * @returns {bigint}
 */
export function roundCementMass(massKg) {
  const mass = toDecimal(massKg, 'значение массы цемента');
  if (mass.units < 0n) {
    throw new CalcError(
      'CALCULATION_ERROR',
      'Масса цемента не может быть отрицательной.',
    );
  }
  if (mass.units === 0n) return 0n;
  return ceilToStep(mass, ROUND_STEP_KG);
}

/**
 * @param {unknown} source
 * @param {unknown} target
 * @param {unknown} volumeM3
 * @returns {bigint}
 */
export function calculateCementMass(source, target, volumeM3) {
  const mass = rawCementMassValue(source, target, volumeM3);
  if (mass.units <= 0n) return 0n;
  return ceilToStep(mass, ROUND_STEP_KG);
}

/**
 * Рассчитать V1 = m1 / 3.1 в литрах, округляя вверх до двух знаков после запятой.
 * @param {unknown} massKg
 * @returns {string}
 */
export function calculateCementVolume(massKg) {
  const mass = toDecimal(massKg, 'значение массы цемента');
  if (mass.units < 0n) {
    throw new CalcError(
      'CALCULATION_ERROR',
      'Масса цемента не может быть отрицательной.',
    );
  }
  if (mass.units === 0n) return '0';

  // V1 = m1 / плотность, л. Плотность 3.1 кг/л храним как 31/10,
  // поэтому делим точно через BigInt и округляем вверх до сотых.
  const density = toDecimal(CEMENT_BULK_DENSITY, 'насыпная плотность цемента');
  const numerator = mass.units * 100n * 10n ** BigInt(density.scale);
  const denominator = density.units * 10n ** BigInt(mass.scale);
  const cents = (numerator + denominator - 1n) / denominator;
  return formatScaled(cents, 2);
}

/**
 * Проверить запрос и выполнить полный расчёт.
 * t1 фиксируется в результате и входит в проверку суммарного времени,
 * но не влияет на m1.
 *
 * @param {{
 *   source: unknown,
 *   target: unknown,
 *   volumeM3: unknown,
 *   timeSinceMixH: unknown,
 *   useTimeH: unknown
 * }} input
 */
export function calculate({
  source,
  target,
  volumeM3,
  timeSinceMixH,
  useTimeH,
}) {
  const direction = validateRequest(
    source,
    target,
    volumeM3,
    useTimeH,
    timeSinceMixH,
  );
  const sourceValue = ensureClass(source);
  const targetValue = ensureClass(target);
  const volume = toDecimal(volumeM3, 'значение объёма');
  const timeSinceMix = toDecimal(timeSinceMixH, 'значение t1');
  const useTime = toDecimal(useTimeH, 'значение t2');

  const rawMass = rawCementMassValue(sourceValue, targetValue, volumeM3);
  const cementMassKg = calculateCementMass(
    sourceValue,
    targetValue,
    volumeM3,
  );
  const cementVolumeL = calculateCementVolume(cementMassKg);

  return {
    source: sourceValue,
    target: targetValue,
    volumeM3: volume.text,
    timeSinceMixH: timeSinceMix.text,
    useTimeH: useTime.text,
    direction,
    stepsUp: stepsUp(sourceValue, targetValue),
    rawCementMassKg: formatScaled(rawMass.units, rawMass.scale),
    cementMassKg,
    cementVolumeL,
    cementRequired: cementMassKg > 0n,
  };
}
