import { Request, Response, NextFunction } from 'express';

import authService from './auth.service';

import apiResponse from '../../utils/apiResponse';


class AuthController {


  async login(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {

    try {

      const result =
        await authService.login(
          req.body,
          {
            deviceType:
              req.body.deviceType,

            deviceModel:
              req.body.deviceModel,

            deviceOs:
              req.body.deviceOs,

            appVersion:
              req.body.appVersion,
          },
        );


      return apiResponse.success(
        res,
        'Login successful',
        result,
      );


    } catch (error) {

      next(error);

    }

  }



  async passwordLogin(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await authService.passwordLogin(req.body);
      return apiResponse.success(res, 'Login successful', result);
    } catch (error) {
      next(error);
    }
  }

  async sendForgotPasswordOtp(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await authService.sendForgotPasswordOtp(req.body);
      return apiResponse.success(res, 'OTP sent successfully', result);
    } catch (error) {
      next(error);
    }
  }

  async resetForgotPassword(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await authService.resetForgotPassword(req.body);
      return apiResponse.success(res, 'Password updated successfully', result);
    } catch (error) {
      next(error);
    }
  }

  async register(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await authService.register(req.body);
      return apiResponse.success(res, 'Registration successful', result);
    } catch (error) {
      next(error);
    }
  }

  async signIn(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await authService.signIn(req.body);
      return apiResponse.success(res, 'Login successful', result);
    } catch (error) {
      next(error);
    }
  }

  async phoneLogin(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await authService.phoneLogin(req.body);
      return apiResponse.success(
        res,
        result.isNewUser
          ? 'Registration successful'
          : 'Login successful',
        result,
      );
    } catch (error) {
      next(error);
    }
  }

  async devLogin(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await authService.devLogin(req.body);
      return apiResponse.success(
        res,
        'Development login successful',
        result,
      );
    } catch (error) {
      next(error);
    }
  }

  async sendOtp(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await authService.sendOtp(req.body);
      return apiResponse.success(res, 'OTP sent successfully', result);
    } catch (error) {
      next(error);
    }
  }

  async verifyOtp(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await authService.verifyOtp(req.body);
      return apiResponse.success(res, 'OTP verified successfully', result);
    } catch (error) {
      next(error);
    }
  }

  async completeProfile(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {

    try {


      const userId =
        (req as Request & {user?: {id: number}}).user?.id;


      if (!userId) {

        throw new Error(
          'Unauthorized user',
        );

      }



      await authService.completeProfile(
        userId,
        req.body,
      );



      return apiResponse.success(
        res,
        'Profile completed successfully',
      );


    } catch (error) {

      next(error);

    }

  }




  async getProfile(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {

    try {


      const userId =
        (req as Request & {user?: {id: number}}).user?.id;



      if (!userId) {

        throw new Error(
          'Unauthorized user',
        );

      }



      const user =
        await authService.getProfile(
          userId,
        );



      return apiResponse.success(
        res,
        'Profile fetched successfully',
        user,
      );


    } catch (error) {

      next(error);

    }

  }

  async social(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const provider = String(req.body?.provider || 'google')
        .trim()
        .toLowerCase();
      if (
        provider !== 'google' &&
        provider !== 'facebook' &&
        provider !== 'apple'
      ) {
        return apiResponse.error(
          res,
          `${provider} login is not available yet. Use Apple, Google, Facebook, or email and password.`,
          400,
        );
      }
      const providerLabel =
        provider === 'facebook'
          ? 'Facebook'
          : provider === 'apple'
            ? 'Apple'
            : 'Google';

      const firebaseToken = String(
        req.body?.firebaseToken || req.body?.idToken || '',
      ).trim();
      const identityToken = String(req.body?.identityToken || '').trim();
      if (!firebaseToken && !(provider === 'apple' && identityToken)) {
        return apiResponse.error(
          res,
          `${providerLabel} sign-in token is required.`,
          400,
        );
      }

      const result = await authService.socialLogin({
        firebaseToken,
        identityToken,
        provider,
        fullName: String(req.body?.fullName || '').trim() || undefined,
        deviceType:
          String(req.body?.deviceType || '').toUpperCase() === 'IOS'
            ? 'IOS'
            : 'ANDROID',
        deviceModel: req.body?.deviceModel,
        deviceOs: req.body?.deviceOs,
        appVersion: req.body?.appVersion,
      });

      return apiResponse.success(
        res,
        `Signed in with ${providerLabel}`,
        result,
      );
    } catch (error) {
      next(error);
    }
  }

  async refresh(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const header = String(req.headers.authorization || '');
      const bearer = header.startsWith('Bearer ')
        ? header.slice(7).trim()
        : '';
      const token = String(req.body?.token || '').trim() || bearer;

      const result = await authService.refreshSession(token);
      return apiResponse.success(res, 'Session refreshed', result);
    } catch (error) {
      next(error);
    }
  }

  async appRelease(req: Request, res: Response, _next: NextFunction) {
    return apiResponse.success(
      res,
      'App release',
      authService.latestAppRelease(String(req.query.lang || '')),
    );
  }

  async recordAppVersion(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const userId = (req as Request & {user?: {id: number}}).user?.id;
      if (!userId) {
        throw new Error('Unauthorized user');
      }
      const result = await authService.recordAppVersion(
        userId,
        req.body?.appVersion,
      );
      return apiResponse.success(res, 'App version saved', result);
    } catch (error) {
      next(error);
    }
  }

  async deleteAccount(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const userId = (req as Request & {user?: {id: number}}).user?.id;

      if (!userId) {
        throw new Error('Unauthorized user');
      }

      await authService.deleteAccount(userId);
      return apiResponse.success(res, 'Account deleted successfully');
    } catch (error) {
      next(error);
    }
  }

}


export default new AuthController();