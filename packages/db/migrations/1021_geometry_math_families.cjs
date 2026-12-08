/* eslint-disable camelcase, typescript/no-unsafe-call, typescript/no-unsafe-member-access */
exports.shorthands = undefined

// Only the family allow-list changes; the normaliser (integer, subtract and
// multiply are already supported) and the hash input are untouched, so every
// existing candidate keeps its hash. CREATE OR REPLACE rewrites no rows and
// takes only a catalog lock, so it is safe on a populated database.
exports.up = (pgm) => {
  pgm.sql(`
CREATE OR REPLACE FUNCTION math_candidate_content_hash(spec jsonb) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
    SELECT encode(sha256(convert_to(jsonb_build_array(spec->'family', expression)::text, 'UTF8')), 'hex')
      FROM math_candidate_expression(spec->'expression') expression
     WHERE expression IS NOT NULL AND spec->>'family' IN
           ('fraction_addition', 'percentage_of_quantity', 'ratio', 'linear_equation',
            'rectangle_area', 'triangle_third_angle');
$$;
  `)
}

exports.down = (pgm) => {
  pgm.sql(`
CREATE OR REPLACE FUNCTION math_candidate_content_hash(spec jsonb) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
    SELECT encode(sha256(convert_to(jsonb_build_array(spec->'family', expression)::text, 'UTF8')), 'hex')
      FROM math_candidate_expression(spec->'expression') expression
     WHERE expression IS NOT NULL AND spec->>'family' IN
           ('fraction_addition', 'percentage_of_quantity', 'ratio', 'linear_equation');
$$;
  `)
}
