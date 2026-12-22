import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as userRepository from '../../src/repositories/user.repository';
import * as farmRepository from '../../src/repositories/farm.repository';
import * as authService from '../../src/services/auth.service';
import * as userService from '../../src/services/user.service';
import * as farmService from '../../src/services/farm.service';
import { registerBodySchema } from '../../src/validators/auth.validator';
import { createFarmBodySchema } from '../../src/validators/farm.validator';
import { ConflictError, NotFoundError, UnauthorizedError } from '../../src/utils/errors.util';
import { hashPassword } from '../../src/utils/password.util';

vi.mock('../../src/repositories/user.repository');
vi.mock('../../src/repositories/farm.repository');

const mockedUserRepo = vi.mocked(userRepository);
const mockedFarmRepo = vi.mocked(farmRepository);

const sampleUser = {
  id: '10000000-0000-4000-8000-000000000001',
  name: 'Alice Farmer',
  email: 'alice@example.com',
  role: 'farmer' as const,
  created_at: '2026-12-22T00:00:00.000Z',
  updated_at: '2026-12-22T00:00:00.000Z',
};

const sampleAdmin = {
  ...sampleUser,
  id: '10000000-0000-4000-8000-000000000003',
  email: 'admin@example.com',
  role: 'admin' as const,
};

describe('auth service & validators', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects unknown role injection during public registration', () => {
    const result = registerBodySchema.safeParse({
      name: 'Mallory',
      email: 'mallory@example.com',
      password: 'Password123!',
      role: 'admin',
    });
    expect(result.success).toBe(false);
  });

  it('registers user with forced farmer role and returns JWT', async () => {
    mockedUserRepo.existsByEmail.mockResolvedValue(false);
    mockedUserRepo.createUser.mockResolvedValue(sampleUser);

    const res = await authService.registerFarmer({
      name: 'Alice Farmer',
      email: 'alice@example.com',
      password: 'Password123!',
    });

    expect(mockedUserRepo.createUser).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'farmer', email: 'alice@example.com' }),
    );
    expect(res.access_token).toBeTruthy();
    expect(res.token_type).toBe('Bearer');
    expect(res.user).not.toHaveProperty('password_hash');
  });

  it('throws 409 when registering duplicate email', async () => {
    mockedUserRepo.existsByEmail.mockResolvedValue(true);
    await expect(
      authService.registerFarmer({
        name: 'Alice',
        email: 'alice@example.com',
        password: 'Password123!',
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('returns uniform 401 for unknown user and wrong password', async () => {
    mockedUserRepo.findByEmailWithPassword.mockResolvedValue(null);
    let errUnknown: unknown;
    try {
      await authService.login({ email: 'nobody@example.com', password: 'Password123!' });
    } catch (e) {
      errUnknown = e;
    }

    const hash = await hashPassword('CorrectPass1!');
    mockedUserRepo.findByEmailWithPassword.mockResolvedValue({ ...sampleUser, password_hash: hash });
    let errWrongPw: unknown;
    try {
      await authService.login({ email: 'alice@example.com', password: 'WrongPassword!' });
    } catch (e) {
      errWrongPw = e;
    }

    expect(errUnknown).toBeInstanceOf(UnauthorizedError);
    expect(errWrongPw).toBeInstanceOf(UnauthorizedError);
    expect((errUnknown as UnauthorizedError).message).toBe((errWrongPw as UnauthorizedError).message);
    expect((errUnknown as UnauthorizedError).code).toBe('INVALID_CREDENTIALS');
  });
});

describe('admin user service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('blocks admin self-deletion', async () => {
    await expect(userService.deleteUser(sampleAdmin.id, sampleAdmin.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(mockedUserRepo.deleteUser).not.toHaveBeenCalled();
  });

  it('blocks last admin self-demotion', async () => {
    mockedUserRepo.findById.mockResolvedValue(sampleAdmin);
    mockedUserRepo.countAdmins.mockResolvedValue(1);

    await expect(
      userService.updateUser(sampleAdmin.id, sampleAdmin.id, { role: 'farmer' }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(mockedUserRepo.updateUser).not.toHaveBeenCalled();
  });
});

describe('farm service & validators', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects out-of-range coordinates and invalid planting stage', () => {
    expect(
      createFarmBodySchema.safeParse({
        farm_name: 'Plot A',
        region: 'oromia',
        latitude: 120,
        longitude: 38,
        crop_type: 'tomato',
      }).success,
    ).toBe(false);

    expect(
      createFarmBodySchema.safeParse({
        farm_name: 'Plot A',
        region: 'oromia',
        latitude: 8.9,
        longitude: 38.7,
        crop_type: 'tomato',
        planting_stage: 'invalid_stage',
      }).success,
    ).toBe(false);
  });

  it('returns 404 when accessing a farm owned by another user', async () => {
    mockedFarmRepo.findFarmByIdAndUser.mockResolvedValue(null);
    await expect(
      farmService.getOwnedFarm('other-user-id', '20000000-0000-4000-8000-000000000001'),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
