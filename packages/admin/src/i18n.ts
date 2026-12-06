import i18n from "i18next"
import { initReactI18next } from "react-i18next"

// The admin app is English only. The moved screens still call
// `t(key, { defaultValue })` in the learner app's "runner" namespace, so keep
// that namespace with no entries: i18next then returns the default and fills
// in its {{placeholders}}.
void i18n.use(initReactI18next).init({
  lng: "en",
  fallbackLng: "en",
  defaultNS: "runner",
  ns: ["runner"],
  resources: { en: { runner: {} } },
  interpolation: { escapeValue: false },
  initAsync: false,
})

export default i18n
