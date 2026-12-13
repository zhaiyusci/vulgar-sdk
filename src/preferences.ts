import {t} from './i18n';
import {applyColorScheme, currentColorScheme, isColorScheme, readColorScheme, saveColorScheme} from './color-scheme';
import {readProofreadingSettings,saveProofreadingSettings,validateProofreadingSettings,type ProofreadingSettings} from './proofreading-settings';

export function initPreferences() {
  const trigger = document.getElementById('openPreferences') as HTMLButtonElement;
  const dialog = document.getElementById('preferencesDialog') as HTMLDialogElement;
  const form = document.getElementById('preferencesForm') as HTMLFormElement;
  const colorScheme = document.getElementById('uiColorScheme') as HTMLSelectElement;
  const error = document.getElementById('preferencesError') as HTMLParagraphElement;
  const proofreading = document.getElementById('proofreadingPreferences') as HTMLFieldSetElement;
  const proofreadingEnabled = document.getElementById('proofreadingEnabled') as HTMLInputElement;
  const languageToolEndpoint = document.getElementById('languageToolEndpoint') as HTMLInputElement;
  const languageToolLanguage = document.getElementById('languageToolLanguage') as HTMLSelectElement;
  const proofreadingValues = ():ProofreadingSettings => ({
    enabled:proofreadingEnabled.checked,
    languageToolEndpoint:languageToolEndpoint.value,
    languageToolLanguage:languageToolLanguage.value,
  });
  applyColorScheme(readColorScheme());
  let originalColorScheme = currentColorScheme();
  let committed = false;
  trigger.title = t('Preferences');
  trigger.setAttribute('aria-label', t('Preferences'));
  trigger.addEventListener('click', () => {
    originalColorScheme = currentColorScheme();
    colorScheme.value = originalColorScheme;
    const settings = readProofreadingSettings();
    proofreadingEnabled.checked = settings.enabled;
    languageToolEndpoint.value=settings.languageToolEndpoint;
    languageToolLanguage.querySelectorAll('option[data-custom-language]').forEach(option=>option.remove());
    if(settings.languageToolLanguage&&![...languageToolLanguage.options].some(option=>option.value===settings.languageToolLanguage)){
      const option=document.createElement('option');option.value=settings.languageToolLanguage;option.textContent=settings.languageToolLanguage;option.dataset.customLanguage='true';languageToolLanguage.append(option);
    }
    languageToolLanguage.value=settings.languageToolLanguage;
    committed = false;
    error.hidden = true;
    dialog.querySelectorAll<HTMLDetailsElement>('#applicationAbout, #thirdPartyLicenses').forEach(section => {section.open = false;});
    dialog.showModal();
  });
  colorScheme.addEventListener('change', () => {
    if (isColorScheme(colorScheme.value)) applyColorScheme(colorScheme.value);
    error.hidden = true;
  });
  proofreading.addEventListener('input', () => {error.hidden = true;});
  form.addEventListener('submit', event => {
    event.preventDefault();
    const apply = (event.submitter as HTMLButtonElement | null)?.value === 'save';
    if (apply) {
      const nextScheme = isColorScheme(colorScheme.value) ? colorScheme.value : originalColorScheme;
      const nextProofreading = proofreadingValues();
      const validationError = validateProofreadingSettings(nextProofreading);
      if (validationError) {error.textContent = t(validationError);error.hidden = false;return;}
      applyColorScheme(nextScheme);
      if (!saveColorScheme(nextScheme)) {
        error.textContent = t('Preferences could not be saved on this device.');
        error.hidden = false;
        return;
      }
      if (!saveProofreadingSettings(nextProofreading)) {
        saveColorScheme(originalColorScheme);
        error.textContent = t('Preferences could not be saved on this device.');error.hidden = false;return;
      }
      committed = true;
    }
    dialog.close();
  });
  dialog.addEventListener('close', () => {
    if (!committed) applyColorScheme(originalColorScheme);
    trigger.focus();
  });
}
