import {
  CLASSES,
  CalcError,
  VOLUME_ERROR,
  calculate,
  checkUpgrade,
  classLabel,
  parseHours,
  parseVolume,
} from './calc.js';

const INTERNAL_ERROR =
  'Не удалось выполнить расчёт из-за внутренней ошибки. Попробуйте ещё раз.';

const STEP_TOPICS = {
  1: 'Исходный класс',
  2: 'Объём остатка',
  3: 'Время t1',
  4: 'Целевой класс',
  5: 'Время t2',
};

const state = {
  view: 1,
  source: null,
  volume: '',
  t1: '',
  target: null,
  t2: '',
  result: null,
  failure: null,
};

const stepViews = new Map(
  [...document.querySelectorAll('.step')].map((section) => [
    section.dataset.step === 'result' ? 'result' : Number(section.dataset.step),
    section,
  ]),
);

const fields = {
  volume: {
    input: document.getElementById('volume-input'),
    error: document.getElementById('volume-error'),
  },
  t1: {
    input: document.getElementById('t1-input'),
    error: document.getElementById('t1-error'),
  },
  t2: {
    input: document.getElementById('t2-input'),
    error: document.getElementById('t2-error'),
  },
};

const targetError = document.getElementById('target-error');
const backButton = document.getElementById('back-button');
const progressTrack = document.getElementById('progress-track');
const progressStep = document.getElementById('progress-step');
const progressTopic = document.getElementById('progress-topic');
const progressSegments = [...document.querySelectorAll('.progress-segment')];

const resultTitle = document.getElementById('result-title');
const resultSuccess = document.getElementById('result-success');
const resultFailure = document.getElementById('result-failure');
const resultMass = document.getElementById('result-mass');
const resultVolume = document.getElementById('result-volume');
const resultNone = document.getElementById('result-none');
const resultNoneClass = document.getElementById('result-none-class');
const failureMessage = document.getElementById('failure-message');

let telegramApp = null;

/**
 * Создать сетку кнопок классов.
 * @param {HTMLElement} grid
 * @param {'source' | 'target'} kind
 */
function buildClassGrid(grid, kind) {
  const fragment = document.createDocumentFragment();

  for (const value of CLASSES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'class-button';
    button.dataset.value = String(value);
    button.textContent = classLabel(value);
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
      if (kind === 'source') {
        chooseSource(value);
      } else {
        chooseTarget(value);
      }
    });
    fragment.append(button);
  }

  grid.append(fragment);
}

/**
 * @param {keyof typeof fields} name
 * @param {string} message
 */
function showFieldError(name, message) {
  const { input, error } = fields[name];
  error.textContent = message;
  error.hidden = false;
  input.setAttribute('aria-invalid', 'true');
  input.focus({ preventScroll: true });
}

/**
 * @param {keyof typeof fields} name
 */
function clearFieldError(name) {
  const { input, error } = fields[name];
  error.textContent = '';
  error.hidden = true;
  input.removeAttribute('aria-invalid');
}

function clearTargetError() {
  targetError.textContent = '';
  targetError.hidden = true;
}

function clearAllErrors() {
  clearFieldError('volume');
  clearFieldError('t1');
  clearFieldError('t2');
  clearTargetError();
}

/**
 * Отметить выбранную кнопку и доступность целых классов.
 * @param {HTMLElement} grid
 * @param {number | null} selectedValue
 */
function syncClassButtons(grid, selectedValue) {
  for (const button of grid.querySelectorAll('.class-button')) {
    const selected = Number(button.dataset.value) === selectedValue;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  }
}

function updateTargetAvailability() {
  if (state.source === null) return;

  for (const button of document
    .getElementById('target-grid')
    .querySelectorAll('.class-button')) {
    let unavailableReason = '';
    try {
      checkUpgrade(state.source, Number(button.dataset.value));
    } catch (error) {
      if (!(error instanceof CalcError)) throw error;
      unavailableReason = error.message;
    }

    button.disabled = Boolean(unavailableReason);
    if (unavailableReason) {
      button.title = unavailableReason;
    } else button.removeAttribute('title');
  }
}

/**
 * Показать конкретный шаг и подготовить его поля.
 * @param {number} view
 */
function prepareStep(view) {
  clearTargetError();

  if (view === 1) {
    syncClassButtons(document.getElementById('source-grid'), state.source);
  } else if (view === 2) {
    clearFieldError('volume');
    fields.volume.input.value = state.volume;
  } else if (view === 3) {
    clearFieldError('t1');
    fields.t1.input.value = state.t1;
  } else if (view === 4) {
    updateTargetAvailability();
    syncClassButtons(document.getElementById('target-grid'), state.target);
  } else if (view === 5) {
    clearFieldError('t2');
    fields.t2.input.value = state.t2;
  }
}

/**
 * @param {number} view
 */
function updateStepProgress(view) {
  const topic = STEP_TOPICS[view];
  progressStep.textContent = `Шаг ${view} из 5`;
  progressTopic.textContent = topic;
  progressTrack.setAttribute('aria-valuenow', String(view));
  progressTrack.setAttribute('aria-valuetext', `Шаг ${view} из 5: ${topic}`);

  progressSegments.forEach((segment, index) => {
    segment.classList.toggle('is-active', index < view);
  });
}

function updateResultProgress() {
  const failed = Boolean(state.failure);
  const label = failed ? 'Расчёт невозможен' : 'Расчёт готов';
  progressStep.textContent = label;
  progressTopic.textContent = 'Результат';
  progressTrack.setAttribute('aria-valuenow', '5');
  progressTrack.setAttribute('aria-valuetext', label);

  progressSegments.forEach((segment) => {
    segment.classList.add('is-active');
  });
}

function updateBackChrome() {
  const canGoBack = typeof state.view === 'number' && state.view > 1;
  backButton.hidden = !canGoBack;

  if (telegramApp?.BackButton) {
    try {
      if (canGoBack) {
        telegramApp.BackButton.show();
      } else {
        telegramApp.BackButton.hide();
      }
    } catch {
      // В старых версиях Telegram BackButton может отсутствовать.
    }
  }
}

function focusCurrentTitle() {
  const section = stepViews.get(state.view);
  const title = section?.querySelector('.step-title');
  if (!title) return;

  requestAnimationFrame(() => {
    title.focus({ preventScroll: true });
  });
}

/**
 * Перерисовать интерфейс под текущее состояние.
 * @param {{ focus?: boolean }} [options]
 */
function renderView({ focus = true } = {}) {
  for (const [key, section] of stepViews) {
    section.hidden = key !== state.view;
  }

  if (state.view === 'result') {
    renderResult();
    updateResultProgress();
  } else {
    prepareStep(state.view);
    updateStepProgress(state.view);
  }

  updateBackChrome();
  window.scrollTo(0, 0);

  if (focus) {
    focusCurrentTitle();
  }
}

function renderResult() {
  const failed = Boolean(state.failure);
  resultTitle.textContent = failed ? 'Расчёт невозможен' : 'Расчёт готов';
  resultSuccess.hidden = failed;
  resultFailure.hidden = !failed;

  if (failed) {
    failureMessage.textContent = state.failure;
    return;
  }

  const result = state.result;
  if (!result) return;

  resultMass.textContent = result.cementMassKg.toString();
  resultVolume.textContent = `${result.cementVolumeM3} м³`;
  resultNone.hidden = result.cementRequired;
  resultNoneClass.textContent = classLabel(result.target);

  document.getElementById('detail-source').textContent = classLabel(result.source);
  document.getElementById('detail-target').textContent = classLabel(result.target);
  document.getElementById('detail-volume').textContent = `${result.volumeM3} м³`;
  document.getElementById('detail-t1').textContent = `${result.timeSinceMixH} ч`;
  document.getElementById('detail-t2').textContent = `${result.useTimeH} ч`;
}

/**
 * @param {number} value
 */
function chooseSource(value) {
  const changed = state.source !== value;

  if (changed) {
    // Целевой класс и t2 зависят от нового исходного класса.
    state.target = null;
    state.t2 = '';
  }

  state.source = value;
  state.result = null;
  state.failure = null;
  state.view = 2;
  renderView();
}

/**
 * @param {number} value
 */
function chooseTarget(value) {
  try {
    checkUpgrade(state.source, value);
  } catch (error) {
    if (error instanceof CalcError) {
      targetError.textContent = error.message;
      targetError.hidden = false;
      return;
    }
    showUnexpectedFailure(error);
    return;
  }

  if (state.target !== value) {
    state.t2 = '';
  }

  state.target = value;
  state.result = null;
  state.failure = null;
  state.view = 5;
  renderView();
}

function goBack() {
  if (typeof state.view !== 'number' || state.view <= 1) return;
  state.view -= 1;
  renderView();
}

function showFailure(message) {
  state.result = null;
  state.failure = message;
  state.view = 'result';
  renderView();
}

/** @param {unknown} error */
function showUnexpectedFailure(error) {
  console.error('Ошибка калькулятора:', error);
  showFailure(INTERNAL_ERROR);
}

function resetCalculation() {
  state.view = 1;
  state.source = null;
  state.volume = '';
  state.t1 = '';
  state.target = null;
  state.t2 = '';
  state.result = null;
  state.failure = null;

  for (const { input } of Object.values(fields)) {
    input.value = '';
  }
  clearAllErrors();
  renderView();
}

/** @param {SubmitEvent} event */
function handleVolumeSubmit(event) {
  event.preventDefault();
  try {
    state.volume = parseVolume(fields.volume.input.value);
  } catch (error) {
    if (error instanceof CalcError) {
      showFieldError('volume', error.message);
    } else {
      console.error('Ошибка проверки объёма:', error);
      showFieldError('volume', VOLUME_ERROR);
    }
    return;
  }

  clearFieldError('volume');
  state.result = null;
  state.failure = null;
  state.view = 3;
  renderView();
}

/** @param {SubmitEvent} event */
function handleT1Submit(event) {
  event.preventDefault();
  try {
    state.t1 = parseHours(fields.t1.input.value, 'время t1');
  } catch (error) {
    if (error instanceof CalcError) {
      showFieldError('t1', error.message);
    } else {
      console.error('Ошибка проверки t1:', error);
      showFieldError(
        't1',
        'Не удалось распознать время t1. Введите число часов не меньше 0 ' +
          '(например, 2 или 2,5).',
      );
    }
    return;
  }

  clearFieldError('t1');
  state.result = null;
  state.failure = null;
  state.view = 4;
  renderView();
}

/** @param {SubmitEvent} event */
function handleT2Submit(event) {
  event.preventDefault();

  let useTime;
  try {
    useTime = parseHours(fields.t2.input.value, 'время t2');
  } catch (error) {
    if (error instanceof CalcError) {
      showFieldError('t2', error.message);
    } else {
      console.error('Ошибка проверки t2:', error);
      showFieldError(
        't2',
        'Не удалось распознать время t2. Введите число часов не меньше 0 ' +
          '(например, 2 или 2,5).',
      );
    }
    return;
  }

  clearFieldError('t2');
  state.t2 = useTime;
  state.result = null;
  state.failure = null;

  try {
    state.result = calculate({
      source: state.source,
      target: state.target,
      volumeM3: state.volume,
      timeSinceMixH: state.t1,
      useTimeH: useTime,
    });
    state.view = 'result';
    renderView();
  } catch (error) {
    if (
      error instanceof CalcError &&
      error.code === 'VOLUME_TIME_RESTRICTION'
    ) {
      state.failure = error.message;
      state.view = 'result';
      renderView();
    } else {
      showUnexpectedFailure(error);
    }
  }
}

/**
 * Применить тему Telegram к CSS-переменным.
 * @param {NonNullable<Window['Telegram']>['WebApp']} app
 */
function applyTelegramTheme(app) {
  const root = document.documentElement;
  const appliedKeys = root.dataset.telegramThemeKeys
    ? root.dataset.telegramThemeKeys.split(',')
    : [];
  appliedKeys.forEach((key) => root.style.removeProperty(key));

  const params = app.themeParams || {};
  const keys = [];
  for (const [name, value] of Object.entries(params)) {
    if (!/^[a-z0-9_]+$/.test(name) || typeof value !== 'string') continue;
    const property = `--tg-theme-${name.replaceAll('_', '-')}`;
    root.style.setProperty(property, value);
    keys.push(property);
  }
  root.dataset.telegramThemeKeys = keys.join(',');
  root.dataset.theme = app.colorScheme === 'dark' ? 'dark' : 'light';
}

function initTelegramApp() {
  const app = window.Telegram?.WebApp;
  if (!app || app === telegramApp) return;

  telegramApp = app;
  try {
    app.ready();
    app.expand();
  } catch {
    // Приложение остаётся рабочим и без этих вызовов.
  }

  applyTelegramTheme(app);

  try {
    app.onEvent('themeChanged', () => applyTelegramTheme(app));
  } catch {
    // Необязательное улучшение.
  }

  try {
    app.BackButton.onClick(goBack);
  } catch {
    // В старых версиях Telegram BackButton может отсутствовать.
  }

  try {
    app.setHeaderColor('secondary_bg_color');
    app.setBackgroundColor('secondary_bg_color');
  } catch {
    // Необязательное оформление.
  }

  updateBackChrome();
}

// --- Инициализация ---

buildClassGrid(document.getElementById('source-grid'), 'source');
buildClassGrid(document.getElementById('target-grid'), 'target');

document.getElementById('volume-form').addEventListener('submit', handleVolumeSubmit);
document.getElementById('t1-form').addEventListener('submit', handleT1Submit);
document.getElementById('t2-form').addEventListener('submit', handleT2Submit);
document.getElementById('restart-button').addEventListener('click', resetCalculation);
document
  .getElementById('restart-error-button')
  .addEventListener('click', resetCalculation);
document.getElementById('edit-t2-button').addEventListener('click', () => {
  state.failure = null;
  state.view = 5;
  renderView();
});
document.getElementById('edit-t1-button').addEventListener('click', () => {
  state.failure = null;
  state.view = 3;
  renderView();
});
backButton.addEventListener('click', goBack);

for (const [name, { input }] of Object.entries(fields)) {
  input.addEventListener('input', () => {
    clearFieldError(name);
  });
}

window.addEventListener('telegram-sdk-ready', initTelegramApp);
const darkScheme = window.matchMedia?.('(prefers-color-scheme: dark)');
darkScheme?.addEventListener?.('change', (event) => {
  if (!telegramApp) {
    document.documentElement.dataset.theme = event.matches ? 'dark' : 'light';
  }
});

renderView({ focus: false });
initTelegramApp();
