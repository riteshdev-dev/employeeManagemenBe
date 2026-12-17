import jwt, { type SignOptions } from 'jsonwebtoken';

export interface TokenUser {
  id: number;
  email: string;
  role: string;
}

export function generateToken(user: TokenUser): string {
  const options: SignOptions = {
    expiresIn: (process.env.JWT_EXPIRES_IN || '1h') as SignOptions['expiresIn']
  };

  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role
    },
    process.env.JWT_SECRET as string,
    options
  );
}
