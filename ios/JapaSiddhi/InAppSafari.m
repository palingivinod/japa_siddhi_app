// Shows Google login, Facebook login and pre-login web links in Safari View
// Controller, inside the app (App Review Guideline 4). iOS only.

#import <SafariServices/SafariServices.h>
#import <UIKit/UIKit.h>
#import <objc/runtime.h>

#import <AppAuth/OIDAuthorizationRequest.h>
#import <AppAuth/OIDAuthorizationService.h>
#import <AppAuth/OIDError.h>
#import <AppAuth/OIDErrorUtilities.h>
#import <AppAuth/OIDExternalUserAgent.h>
#import <AppAuth/OIDExternalUserAgentRequest.h>
#import <AppAuth/OIDExternalUserAgentSession.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTUtils.h>

#pragma mark - Google

/// Presents the Google login page. The redirect comes back through the app's
/// URL scheme, and AppDelegate passes it to GIDSignIn.
@interface JSSafariUserAgent : NSObject <OIDExternalUserAgent, SFSafariViewControllerDelegate>
- (instancetype)initWithPresenter:(UIViewController *)presenter;
@end

@implementation JSSafariUserAgent {
  __weak UIViewController *_presenter;
  __weak id<OIDExternalUserAgentSession> _session;
  SFSafariViewController *_safari;
}

- (instancetype)initWithPresenter:(UIViewController *)presenter {
  if (self = [super init]) {
    _presenter = presenter;
  }
  return self;
}

- (BOOL)presentExternalUserAgentRequest:(id<OIDExternalUserAgentRequest>)request
                                session:(id<OIDExternalUserAgentSession>)session {
  UIViewController *presenter = _presenter ?: RCTPresentedViewController();
  NSURL *url = [request externalUserAgentRequestURL];
  if (_safari || !presenter || !url) {
    return NO;
  }
  _session = session;
  _safari = [[SFSafariViewController alloc] initWithURL:url];
  _safari.delegate = self;
  _safari.dismissButtonStyle = SFSafariViewControllerDismissButtonStyleCancel;
  [presenter presentViewController:_safari animated:YES completion:nil];
  return YES;
}

- (void)dismissExternalUserAgentAnimated:(BOOL)animated completion:(void (^)(void))completion {
  SFSafariViewController *safari = _safari;
  _safari = nil;
  _session = nil;
  if (safari.presentingViewController) {
    [safari.presentingViewController dismissViewControllerAnimated:animated completion:completion];
  } else if (completion) {
    completion();
  }
}

- (void)safariViewControllerDidFinish:(SFSafariViewController *)controller {
  id<OIDExternalUserAgentSession> session = _session;
  _safari = nil;
  _session = nil;
  [session failExternalUserAgentFlowWithError:
      [OIDErrorUtilities errorWithCode:OIDErrorCodeUserCanceledAuthorizationFlow
                       underlyingError:nil
                           description:@"Sign-in was cancelled."]];
}

@end

#pragma mark - Login overrides

@interface JSInAppLogin : NSObject
@end

@implementation JSInAppLogin

+ (void)load {
  // Google: GIDSignIn starts its login page with this AppAuth method.
  Method google = class_getClassMethod(
      [OIDAuthorizationService class],
      NSSelectorFromString(@"presentAuthorizationRequest:presentingViewController:callback:"));
  if (google) {
    method_setImplementation(
        google,
        imp_implementationWithBlock(^id(Class service,
                                        OIDAuthorizationRequest *request,
                                        UIViewController *presenter,
                                        OIDAuthorizationCallback callback) {
          return [service presentAuthorizationRequest:request
                                    externalUserAgent:[[JSSafariUserAgent alloc] initWithPresenter:presenter]
                                             callback:callback];
        }));
  } else {
    NSLog(@"[InAppSafari] Google login hook not found; check the AppAuth version.");
  }

  // Facebook: for URLs that are not "authentication URLs", the SDK uses its own
  // SFSafariViewController instead of ASWebAuthenticationSession.
  Method facebook = class_getInstanceMethod(NSClassFromString(@"FBSDKLoginManager"),
                                            NSSelectorFromString(@"isAuthenticationURL:"));
  if (facebook) {
    method_setImplementation(facebook, imp_implementationWithBlock(^BOOL(id manager, NSURL *url) {
      return NO;
    }));
  } else {
    NSLog(@"[InAppSafari] Facebook login hook not found; check the Facebook SDK version.");
  }
}

@end

#pragma mark - Web links from JavaScript

/// One open page. Calls `onClose` once, however the page goes away.
@interface JSLinkPage : NSObject <SFSafariViewControllerDelegate>
@property (nonatomic, weak) SFSafariViewController *safari;
@property (nonatomic, copy) void (^onClose)(void);
@end

@implementation JSLinkPage

- (instancetype)init {
  if (self = [super init]) {
    // The page sent the user back to the app (for example after a payment).
    [[NSNotificationCenter defaultCenter] addObserver:self
                                             selector:@selector(appLinkOpened)
                                                 name:@"RCTOpenURLNotification"
                                               object:nil];
  }
  return self;
}

- (void)appLinkOpened {
  dispatch_async(dispatch_get_main_queue(), ^{
    [self.safari.presentingViewController dismissViewControllerAnimated:YES
                                                             completion:^{
                                                               [self finish];
                                                             }];
  });
}

- (void)safariViewControllerDidFinish:(SFSafariViewController *)controller {
  // Safari closes itself after this call. Wait for that, so another page can open.
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.7 * NSEC_PER_SEC)),
                 dispatch_get_main_queue(), ^{
                   [self finish];
                 });
}

- (void)finish {
  void (^onClose)(void) = self.onClose;
  self.onClose = nil;
  if (onClose) {
    onClose();
  }
}

- (void)dealloc {
  [[NSNotificationCenter defaultCenter] removeObserver:self];
  if (_onClose) {
    _onClose();
  }
}

@end

@interface InAppSafari : NSObject <RCTBridgeModule>
@end

static BOOL JSIsJapaSiddhiPlayStoreURL(NSURL *url) {
  NSString *absolute = url.absoluteString.lowercaseString ?: @"";
  BOOL playHost = [absolute containsString:@"play.google.com"] ||
                  [absolute containsString:@"market.android.com"] ||
                  [absolute hasPrefix:@"market://"];
  return playHost && [absolute containsString:@"id=com.japasiddhi"];
}

static void JSOpenAppStoreListing(RCTPromiseResolveBlock resolve) {
  NSURL *store = [NSURL URLWithString:@"itms-apps://apps.apple.com/app/id6830778361"];
  [UIApplication.sharedApplication openURL:store
                                   options:@{}
                         completionHandler:^(__unused BOOL opened) {
                           resolve(nil);
                         }];
}

@implementation InAppSafari

RCT_EXPORT_MODULE()

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

- (dispatch_queue_t)methodQueue {
  return dispatch_get_main_queue();
}

/// Resolves when the page is closed.
RCT_EXPORT_METHOD(open:(NSString *)link
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject) {
  NSURL *url = [NSURL URLWithString:link];
  if (JSIsJapaSiddhiPlayStoreURL(url)) {
    JSOpenAppStoreListing(resolve);
    return;
  }
  [self showPage:url resolver:resolve rejecter:reject];
}

/// Opens the link's own app (WhatsApp, Google Meet...) if it is installed,
/// otherwise shows the page in this app. Never opens Safari.
RCT_EXPORT_METHOD(openAppOrPage:(NSString *)link
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject) {
  NSURL *url = [NSURL URLWithString:link];
  if (!url) {
    reject(@"open_failed", @"This link cannot be opened in the app.", nil);
    return;
  }
  if (JSIsJapaSiddhiPlayStoreURL(url)) {
    JSOpenAppStoreListing(resolve);
    return;
  }
  [UIApplication.sharedApplication openURL:url
                                   options:@{UIApplicationOpenURLOptionUniversalLinksOnly : @YES}
                         completionHandler:^(BOOL opened) {
                           if (opened) {
                             resolve(nil);
                           } else {
                             [self showPage:url resolver:resolve rejecter:reject];
                           }
                         }];
}

- (void)showPage:(NSURL *)url
        resolver:(RCTPromiseResolveBlock)resolve
        rejecter:(RCTPromiseRejectBlock)reject {
  if (JSIsJapaSiddhiPlayStoreURL(url)) {
    JSOpenAppStoreListing(resolve);
    return;
  }
  NSString *scheme = url.scheme.lowercaseString;
  UIViewController *presenter = RCTPresentedViewController();
  // SFSafariViewController throws for anything other than http and https.
  if (!presenter || !([scheme isEqualToString:@"https"] || [scheme isEqualToString:@"http"])) {
    reject(@"open_failed", @"This link cannot be opened in the app.", nil);
    return;
  }
  SFSafariViewController *safari = [[SFSafariViewController alloc] initWithURL:url];
  JSLinkPage *page = [JSLinkPage new];
  page.safari = safari;
  page.onClose = ^{
    resolve(nil);
  };
  safari.delegate = page;
  // The delegate is weak, so the page object lives as long as the controller.
  objc_setAssociatedObject(safari, @selector(showPage:resolver:rejecter:), page,
                           OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  [presenter presentViewController:safari animated:YES completion:nil];
}

@end
