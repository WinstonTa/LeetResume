/**
 * The registered GitHub App. Both values are public. While `clientId` is empty the
 * popup hides "Sign in with GitHub" and only the access-token option is offered.
 * See docs/GITHUB_APP.md for how to register the app.
 */
export const GITHUB_APP = {
  clientId: '',
  /** The app's URL name: https://github.com/apps/<slug> */
  slug: '',
};

/** Requested when the user signs in; GitHub's sign-in endpoints do not allow CORS. */
export const LOGIN_ORIGIN = 'https://github.com/login/*';

export const VERIFICATION_URL = 'https://github.com/login/device';
