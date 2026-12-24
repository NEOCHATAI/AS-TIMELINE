// DCTL's maths functions and what each becomes in GLSL.

export type Shape = "same" | "float" | "int" | "bool" | "vec3";

export interface Builtin {
	/** GLSL function, or a template with $0, $1 ... */
	glsl: string;
	args: number;
	returns: Shape;
	/** Works on whole numbers when every argument is one. */
	ints?: boolean;
}

const f = (glsl: string, args = 1, returns: Shape = "same", ints = false): Builtin => ({ glsl, args, returns, ints });

export const BUILTINS: Record<string, Builtin> = {
	_fabs: f("abs"), _fabsf: f("abs"), _abs: f("abs", 1, "same", true), abs: f("abs", 1, "same", true),
	_powf: f("pk_pow", 2), _pow: f("pk_pow", 2),
	_logf: f("log"), _log: f("log"), _log2f: f("log2"), _log2: f("log2"),
	_log10f: f("(log($0) * 0.4342944819)"), _log10: f("(log($0) * 0.4342944819)"),
	_expf: f("exp"), _exp: f("exp"), _exp2f: f("exp2"), _exp2: f("exp2"),
	_exp10f: f("exp2($0 * 3.3219280949)"), _exp10: f("exp2($0 * 3.3219280949)"),
	_sqrtf: f("sqrt"), _sqrt: f("sqrt"), _rsqrtf: f("inversesqrt"), _rsqrt: f("inversesqrt"),
	_cbrtf: f("(sign($0) * pow(abs($0), 0.3333333333))"),
	_fmaxf: f("max", 2), _fmax: f("max", 2), _max: f("max", 2, "same", true), max: f("max", 2, "same", true),
	_fminf: f("min", 2), _fmin: f("min", 2), _min: f("min", 2, "same", true), min: f("min", 2, "same", true),
	_clampf: f("clamp", 3), _clamp: f("clamp", 3, "same", true), clamp: f("clamp", 3, "same", true),
	_saturatef: f("clamp($0, 0.0, 1.0)"), _saturate: f("clamp($0, 0.0, 1.0)"),
	_mix: f("mix", 3), _lerp: f("mix", 3), mix: f("mix", 3),
	_ceil: f("ceil"), _ceilf: f("ceil"), _floor: f("floor"), _floorf: f("floor"),
	_trunc: f("trunc"), _truncf: f("trunc"), _round: f("pk_round"), _roundf: f("pk_round"), _rint: f("roundEven"),
	_fmod: f("pk_fmod", 2), _fmodf: f("pk_fmod", 2), _remainderf: f("($0 - $1 * roundEven($0 / $1))", 2),
	_fdimf: f("max($0 - $1, 0.0)", 2), _fdim: f("max($0 - $1, 0.0)", 2),
	_fmaf: f("($0 * $1 + $2)", 3), _fma: f("($0 * $1 + $2)", 3), _fdivide: f("($0 / $1)", 2), _frecip: f("(1.0 / $0)"),
	_hypotf: f("sqrt($0 * $0 + $1 * $1)", 2), _hypot: f("sqrt($0 * $0 + $1 * $1)", 2),
	_copysignf: f("(($1) < 0.0 ? -abs($0) : abs($0))", 2, "float"), _copysign: f("(($1) < 0.0 ? -abs($0) : abs($0))", 2, "float"),
	_sinf: f("sin"), _sin: f("sin"), _cosf: f("cos"), _cos: f("cos"), _tanf: f("tan"), _tan: f("tan"),
	_asinf: f("asin"), _asin: f("asin"), _acosf: f("acos"), _acos: f("acos"), _atanf: f("atan"), _atan: f("atan"),
	_atan2f: f("atan", 2), _atan2: f("atan", 2),
	_sinhf: f("sinh"), _sinh: f("sinh"), _coshf: f("cosh"), _cosh: f("cosh"), _tanhf: f("tanh"), _tanh: f("tanh"),
	_asinhf: f("asinh"), _acoshf: f("acosh"), _atanhf: f("atanh"),
	_sinpif: f("sin($0 * 3.14159265359)"), _cospif: f("cos($0 * 3.14159265359)"),
	_radians: f("radians"), _degrees: f("degrees"),
	_length: f("length", 1, "float"), length: f("length", 1, "float"), _normalize: f("normalize"), normalize: f("normalize"),
	_dot: f("dot", 2, "float"), dot: f("dot", 2, "float"), _cross: f("cross", 2), cross: f("cross", 2),
	isinf: f("isinf", 1, "bool"), isnan: f("isnan", 1, "bool"), _isinf: f("isinf", 1, "bool"), _isnan: f("isnan", 1, "bool"),
	signbit: f("($0 < 0.0)", 1, "bool"),
};

export const VECTOR_MAKERS: Record<string, string> = {
	make_float2: "vec2", make_float3: "vec3", make_float4: "vec4",
	make_int2: "ivec2", make_int3: "ivec3", make_int4: "ivec4",
	to_float2: "vec2", to_float3: "vec3", to_float4: "vec4",
	to_float2_s: "vec2", to_float3_s: "vec3", to_float4_s: "vec4",
};

export const CONSTANTS: Record<string, string> = {
	M_PI: "3.14159265359", M_PI_F: "3.14159265359", _PI: "3.14159265359", M_PI_2: "1.57079632679", M_E: "2.71828182846",
	M_LN2: "0.69314718056", M_LN10: "2.30258509299", M_SQRT2: "1.41421356237", FLT_MAX: "3.402823e38", FLT_MIN: "1.175494e-38", FLT_EPSILON: "1.192093e-7",
};

export const SCALAR_TYPES: Record<string, string> = {
	void: "void", float: "float", double: "float", half: "float", int: "int", short: "int", char: "int", long: "int", uint: "uint", unsigned: "uint", bool: "bool",
	float2: "vec2", float3: "vec3", float4: "vec4", int2: "ivec2", int3: "ivec3", int4: "ivec4",
	__TEXTURE__: "texture", __TEXTURE2D__: "texture",
};
