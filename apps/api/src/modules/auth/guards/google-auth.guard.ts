import { ExecutionContext, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthGuard } from '@nestjs/passport';

@Injectable()
export class GoogleAuthGuard extends AuthGuard('google') {
  constructor(private readonly config: ConfigService) {
    super();
  }

  override canActivate(context: ExecutionContext) {
    if (this.config.get('GOOGLE_OAUTH_ENABLED') !== 'true') {
      throw new ServiceUnavailableException('Đăng nhập bằng Google chưa được bật.');
    }
    return super.canActivate(context);
  }
}
