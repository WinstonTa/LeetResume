/**
 * The registered GitHub App. Both values are public. A fork should register its own
 * (docs/GITHUB_APP.md); with an empty `clientId` only the access-token option is offered.
 */
export const GITHUB_APP = {
  clientId: 'Iv23lis8Z3sTsof1XxlB',
  /** The app's URL name: https://github.com/apps/<slug> */
  slug: 'leetresume',
};

/** Requested when the user signs in; GitHub's sign-in endpoints do not allow CORS. */
export const LOGIN_ORIGIN = 'https://github.com/login/*';

export const VERIFICATION_URL = 'https://github.com/login/device';
