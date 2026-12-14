import { KEY_SHAPES } from '../server/src/platform/secretShapes.shared.ts';
export const MAX_BYTES = 1024 * 1024;
export const SECRET_FILES = /(^|\/)(\.env(\..+)?|\.npmrc|\.netrc|\.pypirc|local\.key|signing\.key|.+\.key|credentials\.json|service-account.*\.json|settings\.local\.json|id_(rsa|ed25519|ecdsa|dsa)|.+\.(pem|p12|pfx|p8|keystore|jks|mobileprovision|provisionprofile))$/;
export const SECRET_TEXT = KEY_SHAPES.map((shape) => [shape.pattern, shape.what]);

export const isSecretFile = (file) => SECRET_FILES.test(file) && !file.endsWith('.example');
export const secretsIn = (text) => SECRET_TEXT.filter(([pattern]) => pattern.test(text)).map(([, what]) => what);
