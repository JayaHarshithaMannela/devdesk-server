export interface User {
  id: string;
  email: string;
  passwordHash: string;
  createdAt: string;
}

export interface UserCredentials {
  email: string;
  password: string;
}
