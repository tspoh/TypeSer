package p.root;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface EntityRootEntryPointRepo extends JpaRepository<EntityRootEntryPoint, Integer> {

    List<EntityRootEntryPoint> findAllByDeletedFalseOrderById();
}
