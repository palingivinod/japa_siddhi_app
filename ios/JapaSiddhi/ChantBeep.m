#import <AVFoundation/AVFoundation.h>
#import <React/RCTBridgeModule.h>

@interface ChantBeep : NSObject <RCTBridgeModule>
@end

@implementation ChantBeep {
  AVAudioPlayer *_player;
}

RCT_EXPORT_MODULE(ChantBeep);

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (AVAudioPlayer *)ensurePlayer
{
  if (_player) {
    return _player;
  }
  NSURL *url = [[NSBundle mainBundle] URLForResource:@"beep_sound" withExtension:@"mp3"];
  if (!url) {
    return nil;
  }
  NSError *error = nil;
  AVAudioSession *session = [AVAudioSession sharedInstance];
  [session setCategory:AVAudioSessionCategoryPlayback error:nil];
  [session setActive:YES error:nil];
  AVAudioPlayer *player = [[AVAudioPlayer alloc] initWithContentsOfURL:url error:&error];
  if (!player || error) {
    return nil;
  }
  player.volume = 1.0;
  [player prepareToPlay];
  _player = player;
  return _player;
}

RCT_EXPORT_METHOD(preload)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    [self ensurePlayer];
  });
}

RCT_EXPORT_METHOD(play)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    AVAudioPlayer *player = [self ensurePlayer];
    if (!player) {
      return;
    }
    player.currentTime = 0;
    [player play];
  });
}

RCT_EXPORT_METHOD(release)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self->_player) {
      [self->_player stop];
    }
    self->_player = nil;
  });
}

@end
