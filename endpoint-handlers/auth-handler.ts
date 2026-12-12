import {auth} from '../backend/auth.js';
import type { Request, Response } from 'express';

import { fromNodeHeaders } from "better-auth/node";
import { createUser } from '../backend/user.js';
import { validateUsername } from '../backend/username-validation.js';
import { BadRequestError } from '../backend/errors.js';

// No try/catch in these handlers: better-auth throws APIError with a proper status and
// a user-facing message (e.g. 401 "Invalid email or password"), and the error
// middleware passes those through to the client.

export const handleSignIn = async (req: Request, res: Response) => {
    const session = await auth.api.signInEmail({
        body: {
          email: req.body.email,
          password: req.body.password,
          rememberMe: true,
        },
        headers: fromNodeHeaders(req.headers),
      });

    return res.json(session);
};

export const handleSignOut = async (req: Request, res: Response) => {
    await auth.api.signOut({
      headers: fromNodeHeaders(req.headers),
    });

    return res.json({
      success: true,
      message: "Signed out successfully"
    });
}

export const handleMe = async (req: Request, res: Response) => {
    const session = await auth.api.getSession({
        headers: fromNodeHeaders(req.headers),
        });
    return res.json(session);
};

export const handleSignUpPhone = async (req: Request, res: Response) => {
    // Never log the body here: it contains the password.
    const { email, phoneNumber, name, password, username } = req.body;

    const validation = validateUsername(username);
    if (!validation.valid) {
        throw new BadRequestError(validation.error);
    }

    const user = await createUser({ email, phoneNumber, name, password, username });
    console.log("[auth] signed up user", user.user.id);
    return res.json(user);
};

// export const handleSignInPhone = async (req: Request, res: Response) => {
//       // TODO - can I use this instead of the email one???
//     const session = await auth.api.signInPhoneNumber({
//         body: {
//           phoneNumber: req.body.phoneNumber,
//           password: req.body.password,
//           rememberMe: true,
//         },
//         headers: fromNodeHeaders(req.headers),
//       });
//     return res.json(session);
// };