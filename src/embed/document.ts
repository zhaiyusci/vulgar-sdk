import {mountDocumentEditor} from '../document-editor-session';
import {initLocale} from '../i18n';
import {initPreferences} from '../preferences';
import {exposeEditor} from './bridge';

initLocale();
initPreferences();
document.body.dataset.documentView='editor';
document.body.dataset.embeddedEditor='document';
document.getElementById('documentHome')!.hidden=true;
exposeEditor(mountDocumentEditor());
