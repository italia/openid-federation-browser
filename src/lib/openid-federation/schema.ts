import Ajv, {
  type AnySchema,
  type ErrorObject,
  type ValidateFunction,
} from "ajv";
import addFormats from "ajv-formats";
import headerEntityConfiguration from "./schemas/headerEntityConfiguration.schema.json";
import subordinateStatement from "./schemas/subordinateStatement.schema.json";
import headerTrustMark from "./schemas/headerTrustMark.schema.json";
import trustMark from "./schemas/trustMark.schema.json";

const avj = new Ajv({
  logger: console,
  allErrors: true,
  verbose: true,
  $data: true,
});

addFormats(avj);

/** Claims allowed only in Subordinate Statements (OpenID Federation 1.0 §3.1.3). */
const SUBORDINATE_ONLY_CLAIMS = [
  "metadata_policy",
  "metadata_policy_crit",
  "constraints",
  "source_endpoint",
] as const;

const pathLabel = (instancePath: string) =>
  instancePath ? instancePath.replace(/^\//, "").replace(/\//g, ".") : "data";

const formatNotError = (error: ErrorObject): string | undefined => {
  const schema = error.schema;
  if (!schema || typeof schema !== "object") return undefined;

  const notSchema = schema as Record<string, unknown>;
  if (Array.isArray(notSchema.anyOf)) {
    const present = SUBORDINATE_ONLY_CLAIMS.filter((claim) => {
      const data = error.data;
      return (
        data !== null &&
        typeof data === "object" &&
        !Array.isArray(data) &&
        claim in data
      );
    });
    if (present.length > 0) {
      return `must not contain subordinate-only claim(s): ${present.join(", ")}`;
    }
  }

  const label = pathLabel(error.instancePath);
  if ("const" in notSchema) {
    return `${label} must not be ${JSON.stringify(notSchema.const)}`;
  }
  if (Array.isArray(notSchema.enum)) {
    return `${label} must not be one of: ${notSchema.enum
      .map((value) => JSON.stringify(value))
      .join(", ")}`;
  }

  return undefined;
};

const formatSchemaErrors = (
  errors: ErrorObject[] | null | undefined,
): string | undefined => {
  if (!errors?.length) return undefined;

  const messages = errors.map((error) => {
    if (error.keyword === "not") {
      return formatNotError(error) ?? avj.errorsText([error]);
    }
    return avj.errorsText([error]);
  });

  return [...new Set(messages)].join(", ");
};

type EntityConfigurationSchemaDocument = {
  title?: string;
  $id?: string;
};

const entityConfigurationModules =
  import.meta.glob<EntityConfigurationSchemaDocument>(
    "./schemas/entity-configuration/*.schema.json",
    { eager: true, import: "default" },
  );

export const DEFAULT_ENTITY_CONFIGURATION_SCHEMA = "openid-federation-1.0";

const schemaIdFromPath = (path: string) => {
  const fileName = path.split("/").pop() ?? path;
  return fileName.replace(/\.schema\.json$/, "");
};

type LoadedEntityConfigurationSchema = {
  id: string;
  title: string;
  url?: string;
  validate: ValidateFunction;
};

const loadedEntityConfigurationSchemas: LoadedEntityConfigurationSchema[] =
  Object.entries(entityConfigurationModules)
    .map(([path, schema]) => {
      const id = schemaIdFromPath(path);
      return {
        id,
        title: schema.title?.trim() || id,
        url: schema.$id,
        validate: avj.compile(schema as AnySchema),
      };
    })
    .sort((a, b) => {
      if (a.id === DEFAULT_ENTITY_CONFIGURATION_SCHEMA) return -1;
      if (b.id === DEFAULT_ENTITY_CONFIGURATION_SCHEMA) return 1;
      return a.title.localeCompare(b.title);
    });

export type EntityConfigurationSchemaOption = {
  id: string;
  title: string;
  url?: string;
};

export const entityConfigurationSchemaOptions: EntityConfigurationSchemaOption[] =
  loadedEntityConfigurationSchemas.map(({ id, title, url }) => ({
    id,
    title,
    url,
  }));

const entityConfigurationValidators = new Map(
  loadedEntityConfigurationSchemas.map((schema) => [
    schema.id,
    schema.validate,
  ]),
);

const headerEntityConfigurationValidator = avj.compile(
  headerEntityConfiguration,
);
const subordinateStatementValidator = avj.compile(subordinateStatement);
const headerTrustMarkValidator = avj.compile(headerTrustMark);
const trustMarkValidator = avj.compile(trustMark);

export const validateHeaderEntityConfiguration = async (
  header: object,
): Promise<[boolean, string | undefined]> => {
  const valid = await headerEntityConfigurationValidator(header);

  if (valid) {
    return [true, undefined];
  }

  return [false, formatSchemaErrors(headerEntityConfigurationValidator.errors)];
};

export const validateEntityConfigurationSchema = async (
  ec: object,
  schemaId: string = DEFAULT_ENTITY_CONFIGURATION_SCHEMA,
): Promise<[boolean, string | undefined]> => {
  const validator =
    entityConfigurationValidators.get(schemaId) ??
    entityConfigurationValidators.get(DEFAULT_ENTITY_CONFIGURATION_SCHEMA);

  if (!validator) {
    return [false, "No entity configuration schema is loaded"];
  }

  const valid = await validator(ec);

  if (valid) {
    return [true, undefined];
  }

  return [false, formatSchemaErrors(validator.errors)];
};

export const validateHeaderTrustMark = async (
  tm: object,
): Promise<[boolean, string | undefined]> => {
  const valid = await headerTrustMarkValidator(tm);

  if (valid) {
    return [true, undefined];
  }

  return [false, formatSchemaErrors(headerTrustMarkValidator.errors)];
};

export const validateTrustMark = async (
  tm: object,
): Promise<[boolean, string | undefined]> => {
  const valid = await trustMarkValidator(tm);

  if (valid) {
    return [true, undefined];
  }

  return [false, formatSchemaErrors(trustMarkValidator.errors)];
};

export const validateSubordinateStatementSchema = async (
  sub: object,
): Promise<[boolean, string | undefined]> => {
  const valid = await subordinateStatementValidator(sub);

  if (valid) {
    return [true, undefined];
  }

  return [false, formatSchemaErrors(subordinateStatementValidator.errors)];
};
