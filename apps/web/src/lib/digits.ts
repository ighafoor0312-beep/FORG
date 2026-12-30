/** Phones set to Dari or Pashto often type Persian (۰-۹) or Arabic-Indic (٠-٩) digits. */
export const toLatinDigits = (value: string) =>
  value
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
