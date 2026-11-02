import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import type { Env } from '../config/env';

@Injectable()
export class PasswordService {
  private readonly rounds: number;
  /** Compared against when the account does not exist, so response time doesn't reveal it. */
  private dummyHash?: Promise<string>;

  constructor(config: ConfigService<Env, true>) {
    this.rounds = config.get('BCRYPT_ROUNDS', { infer: true });
  }

  hash(plain: string): Promise<string> {
    return bcrypt.hash(plain, this.rounds);
  }

  verify(plain: string, hash: string): Promise<boolean> {
    return bcrypt.compare(plain, hash);
  }

  async verifyDummy(plain: string): Promise<void> {
    this.dummyHash ??= bcrypt.hash('dummy-password-for-timing', this.rounds);
    await bcrypt.compare(plain, await this.dummyHash);
  }
}
