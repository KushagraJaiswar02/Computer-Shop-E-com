/**
 * Shop details shown on the About, Contact and Policies pages and in the footer.
 *
 * Fill in a value and rebuild the site to publish it. Anything left empty is shown on those pages as a
 * marked gap, such as "[Phone number: to be added by the shop]", so an unfinished detail is never mistaken
 * for a real one. Only publish what the business has confirmed.
 */
export const businessConfig = {
  legalName: '',
  address: '',
  phone: '',
  email: '',
  openingHours: '',
  gstin: '',
  /** One paragraph about the shop, in the owner's words. */
  about: '',
  /** Each policy is a list of paragraphs. */
  policies: {
    shipping: [] as string[],
    returns: [] as string[],
    warranty: [] as string[],
    privacy: [] as string[],
    terms: [] as string[],
  },
};
