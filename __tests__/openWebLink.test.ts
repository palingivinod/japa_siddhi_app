import {isJapaSiddhiPlayStoreUrl} from '../src/utils/openWebLink';

describe('isJapaSiddhiPlayStoreUrl', () => {
  it('matches this app Play Store listing', () => {
    expect(
      isJapaSiddhiPlayStoreUrl(
        'https://play.google.com/store/apps/details?id=com.japasiddhi',
      ),
    ).toBe(true);
    expect(
      isJapaSiddhiPlayStoreUrl('market://details?id=com.japasiddhi'),
    ).toBe(true);
  });

  it('leaves other links alone', () => {
    expect(
      isJapaSiddhiPlayStoreUrl('https://apps.apple.com/app/id6830778361'),
    ).toBe(false);
    expect(
      isJapaSiddhiPlayStoreUrl(
        'https://play.google.com/store/apps/details?id=com.other.app',
      ),
    ).toBe(false);
    expect(isJapaSiddhiPlayStoreUrl('https://japasiddhi.com')).toBe(false);
  });
});
