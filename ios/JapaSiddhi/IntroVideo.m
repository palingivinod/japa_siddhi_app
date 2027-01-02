#import <AVFoundation/AVFoundation.h>
#import <AVKit/AVKit.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTUtils.h>
#import <UIKit/UIKit.h>

@interface IntroVideo : NSObject <RCTBridgeModule>
@end

@implementation IntroVideo

RCT_EXPORT_MODULE(IntroVideo);

+ (BOOL)requiresMainQueueSetup
{
  return YES;
}

- (NSURL *)urlForSource:(NSString *)source
{
  NSString *value = [source stringByTrimmingCharactersInSet:
      [NSCharacterSet whitespaceAndNewlineCharacterSet]];
  if (value.length == 0) {
    return nil;
  }
  if ([value hasPrefix:@"bundle://"]) {
    NSString *file = [value substringFromIndex:[@"bundle://" length]];
    NSString *name = [file stringByDeletingPathExtension];
    NSString *ext = [file pathExtension];
    if (name.length == 0) {
      return nil;
    }
    if (ext.length == 0) {
      ext = @"mp4";
    }
    return [[NSBundle mainBundle] URLForResource:name withExtension:ext];
  }
  if ([value hasPrefix:@"file://"] || [value hasPrefix:@"/"]) {
    return [NSURL fileURLWithPath:[value stringByReplacingOccurrencesOfString:@"file://"
                                                                 withString:@""]];
  }
  return [NSURL URLWithString:value];
}

RCT_EXPORT_METHOD(play:(NSString *)url
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  NSURL *videoURL = [self urlForSource:url ?: @""];
  if (!videoURL) {
    reject(@"E_URL", @"Video file is missing.", nil);
    return;
  }
  dispatch_async(dispatch_get_main_queue(), ^{
    AVAudioSession *session = [AVAudioSession sharedInstance];
    [session setCategory:AVAudioSessionCategoryPlayback error:nil];
    [session setActive:YES error:nil];
    UIViewController *presenter = RCTPresentedViewController();
    if (!presenter) {
      reject(@"E_PLAY", @"Could not open the video.", nil);
      return;
    }
    AVPlayerViewController *playerVC = [AVPlayerViewController new];
    playerVC.player = [AVPlayer playerWithURL:videoURL];
    playerVC.modalPresentationStyle = UIModalPresentationFullScreen;
    [presenter presentViewController:playerVC
                            animated:YES
                          completion:^{
                            [playerVC.player play];
                            resolve(@YES);
                          }];
  });
}

@end
