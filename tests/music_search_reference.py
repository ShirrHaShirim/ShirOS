from shiros.domains import music_graph


def _search_pattern(term: str) -> str:
    """User-entered percent and underscore characters are literal, not SQL wildcards."""
    return "%" + term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def _search_condition(alias: str, parameter: str) -> str:
    """Search one scoped entity, without changing the library's object kind."""
    return f"{alias}.id IN (SELECT id FROM search_matches_{parameter})"


def _search_matches(parameter: str) -> str:
    """A keyword's matching associations are reused by Work hierarchy expansion."""
    return (
        f"search_matches_{parameter} AS MATERIALIZED "
        f"(SELECT DISTINCT link.origin_id AS id FROM search_links link JOIN search_names target "
        f"ON target.id=link.target_id WHERE "
        f"(target.title ILIKE :{parameter} OR target.aliases ILIKE :{parameter} "
        f"OR target.catalogue ILIKE :{parameter} OR target.barcode ILIKE :{parameter} "
        f"OR target.genres ILIKE :{parameter} OR target.tags ILIKE :{parameter}))"
    )


SEARCH_CTES = (
    """
search_paths AS MATERIALIZED (WITH RECURSIVE
edges AS ("""
    + music_graph.EDGES
    + """), pairs(work_id,node_id) AS (
 SELECT o.id,o.id FROM music_objects o WHERE o.scope_id=:s AND o.kind='work'
 UNION SELECT p.work_id,e.a FROM pairs p JOIN edges e
 ON e.scope_id=:s AND e.b=p.node_id
) SELECT CAST(:s AS uuid) AS scope_id,node_id AS entity_id,work_id FROM pairs),
search_relations AS MATERIALIZED (
 SELECT r.* FROM music_relations r JOIN music_objects a ON a.id=r.subject_id
 JOIN music_objects b ON b.id=r.object_id WHERE r.scope_id=:s
 AND a.scope_id=:s AND b.scope_id=:s
), search_tracks AS MATERIALIZED (
 SELECT t.id,t.release_id FROM music_tracks t JOIN music_objects o ON o.id=t.id
 WHERE t.scope_id=:s AND o.scope_id=:s
), search_genres AS MATERIALIZED (
 SELECT path.entity_id,string_agg(n.name,' ') AS names FROM search_paths path
 JOIN music_taxonomy_links tag ON tag.object_id=path.work_id
 AND tag.scope_id=:s AND tag.namespace='genre'
 JOIN music_taxonomy n ON n.id=tag.node_id AND n.scope_id=:s AND NOT n.deleted
 GROUP BY path.entity_id
), search_tags AS MATERIALIZED (
 SELECT tag.object_id,string_agg(n.name,' ') AS names FROM music_taxonomy_links tag
 JOIN music_taxonomy n ON n.id=tag.node_id AND n.scope_id=:s AND NOT n.deleted
 WHERE tag.scope_id=:s AND tag.namespace='tag' GROUP BY tag.object_id
), search_names AS MATERIALIZED (
 SELECT o.id,o.kind,o.title,p.data->>'aliases' AS aliases,
 COALESCE(w.catalogue,release.catalogue) AS catalogue,release.barcode,
 genres.names AS genres,tags.names AS tags
 FROM music_objects o LEFT JOIN music_profiles p ON p.id=o.id AND p.scope_id=:s
 LEFT JOIN music_works w ON w.id=o.id LEFT JOIN music_releases release ON release.id=o.id
 LEFT JOIN search_genres genres ON genres.entity_id=o.id
 LEFT JOIN search_tags tags ON tags.object_id=o.id
 WHERE o.scope_id=:s
), search_contents AS MATERIALIZED (
 SELECT subject_id AS origin_id,object_id AS target_id FROM search_relations
 WHERE role<>'parent_recording'
 UNION SELECT t.release_id,r.object_id FROM search_tracks t JOIN search_relations r
 ON r.subject_id=t.id
), search_links AS MATERIALIZED (
 SELECT id AS origin_id,id AS target_id FROM search_names
 UNION SELECT origin_id,target_id FROM search_contents
 UNION SELECT a.origin_id,b.object_id FROM search_contents a JOIN search_names target
 ON target.id=a.target_id AND target.kind IN ('work','recording')
 JOIN search_relations b ON b.subject_id=a.target_id JOIN search_names person
 ON person.id=b.object_id AND person.kind IN ('person','group','organization')
 UNION SELECT entity_id,work_id FROM search_paths
 UNION SELECT p.entity_id,r.object_id FROM search_paths p JOIN search_relations r
 ON r.subject_id=p.work_id AND r.role IN ('composer','arranger','publisher')
 UNION SELECT object_id,subject_id FROM search_relations
 UNION SELECT parent.object_id,credit.object_id FROM search_relations parent
 JOIN search_relations credit ON credit.subject_id=parent.subject_id
 WHERE parent.role='parent_recording' AND credit.role<>'parent_recording'
 UNION SELECT r.object_id,parent.subject_id FROM search_relations r
 JOIN search_relations parent ON parent.object_id=r.subject_id
 AND parent.role IN ('work','recording','parent_work')
 UNION SELECT r.object_id,p.entity_id FROM search_relations r JOIN search_paths p
 ON p.work_id=r.subject_id
 UNION SELECT r.object_id,t.release_id FROM search_relations r JOIN search_tracks t
 ON t.id=r.subject_id
 UNION SELECT work_id,entity_id FROM search_paths
 UNION SELECT p.work_id,r.object_id FROM search_paths p JOIN search_relations r
 ON r.subject_id=p.entity_id JOIN search_names person ON person.id=r.object_id
 AND person.kind IN ('person','group','organization')
 UNION SELECT r.object_id,p.work_id FROM search_relations r JOIN search_paths p
 ON p.entity_id=r.subject_id
 JOIN search_names credited ON credited.id=r.object_id
 AND credited.kind IN ('person','group','organization')
) """
)
