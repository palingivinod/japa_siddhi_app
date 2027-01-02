#import <AVFoundation/AVFoundation.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>

@interface RemoteAudio : RCTEventEmitter <RCTBridgeModule>
@end

@implementation RemoteAudio {
  AVPlayer *_player;
  id _timeObserver;
  id _endObserver;
  NSString *_currentUrl;
  BOOL _hasListeners;
}

RCT_EXPORT_MODULE(RemoteAudio);

+ (BOOL)requiresMainQueueSetup
{
  return YES;
}

- (NSArray<NSString *> *)supportedEvents
{
  return @[ @"RemoteAudioProgress" ];
}

- (void)startObserving
{
  _hasListeners = YES;
}

- (void)stopObserving
{
  _hasListeners = NO;
}

- (void)activateSession
{
  AVAudioSession *session = [AVAudioSession sharedInstance];
  [session setCategory:AVAudioSessionCategoryPlayback error:nil];
  [session setActive:YES error:nil];
}

- (double)seconds:(CMTime)time
{
  if (!CMTIME_IS_NUMERIC(time)) {
    return 0;
  }
  double value = CMTimeGetSeconds(time);
  return isfinite(value) && value > 0 ? value : 0;
}

- (void)emitPlaying:(BOOL)playing completed:(BOOL)completed
{
  if (!_hasListeners) {
    return;
  }
  double positionMs = 0;
  double durationMs = 0;
  if (_player) {
    positionMs = [self seconds:_player.currentTime] * 1000.0;
    if (_player.currentItem) {
      durationMs = [self seconds:_player.currentItem.duration] * 1000.0;
    }
  }
  [self sendEventWithName:@"RemoteAudioProgress"
                     body:@{
                       @"url" : _currentUrl ?: @"",
                       @"positionMs" : @(positionMs),
                       @"durationMs" : @(durationMs),
                       @"playing" : @(playing),
                       @"completed" : @(completed),
                     }];
}

- (void)removeObservers
{
  if (_timeObserver && _player) {
    [_player removeTimeObserver:_timeObserver];
  }
  _timeObserver = nil;
  if (_endObserver) {
    [[NSNotificationCenter defaultCenter] removeObserver:_endObserver];
    _endObserver = nil;
  }
}

- (void)releasePlayer
{
  [self removeObservers];
  if (_player) {
    [_player pause];
    [_player replaceCurrentItemWithPlayerItem:nil];
  }
  _player = nil;
  _currentUrl = nil;
}

- (void)startProgress
{
  [self removeObservers];
  if (!_player) {
    return;
  }
  __weak RemoteAudio *weakSelf = self;
  _timeObserver = [_player addPeriodicTimeObserverForInterval:CMTimeMake(1, 4)
                                                       queue:dispatch_get_main_queue()
                                                  usingBlock:^(__unused CMTime time) {
                                                    RemoteAudio *strongSelf = weakSelf;
                                                    if (!strongSelf || !strongSelf->_player) {
                                                      return;
                                                    }
                                                    BOOL playing = strongSelf->_player.rate > 0;
                                                    [strongSelf emitPlaying:playing completed:NO];
                                                  }];
  _endObserver = [[NSNotificationCenter defaultCenter]
      addObserverForName:AVPlayerItemDidPlayToEndTimeNotification
                  object:_player.currentItem
                   queue:[NSOperationQueue mainQueue]
              usingBlock:^(__unused NSNotification *note) {
                RemoteAudio *strongSelf = weakSelf;
                if (!strongSelf) {
                  return;
                }
                [strongSelf emitPlaying:NO completed:YES];
              }];
}

RCT_EXPORT_METHOD(play:(NSString *)url
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  NSString *value = [url stringByTrimmingCharactersInSet:
      [NSCharacterSet whitespaceAndNewlineCharacterSet]];
  if (value.length == 0) {
    reject(@"E_URL", @"Audio URL is empty.", nil);
    return;
  }
  dispatch_async(dispatch_get_main_queue(), ^{
    [self activateSession];
    if (self->_player && [self->_currentUrl isEqualToString:value]) {
      [self->_player play];
      [self startProgress];
      resolve(@YES);
      return;
    }
    [self releasePlayer];
    NSURL *audioURL = [NSURL URLWithString:value];
    if (!audioURL) {
      reject(@"E_URL", @"Audio URL is invalid.", nil);
      return;
    }
    self->_currentUrl = [value copy];
    self->_player = [AVPlayer playerWithURL:audioURL];
    [self startProgress];
    [self->_player play];
    resolve(@YES);
  });
}

RCT_EXPORT_METHOD(pause:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self->_player) {
      [self->_player pause];
      [self emitPlaying:NO completed:NO];
    }
    resolve(@YES);
  });
}

RCT_EXPORT_METHOD(stop:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    [self releasePlayer];
    resolve(@YES);
  });
}

RCT_EXPORT_METHOD(isPlaying:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    BOOL playing = self->_player && self->_player.rate > 0;
    resolve(@(playing));
  });
}

- (void)invalidate
{
  dispatch_async(dispatch_get_main_queue(), ^{
    [self releasePlayer];
  });
}

@end
